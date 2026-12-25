import { AgentError, AGENT_ERROR_CODES } from './errors.js'
import { verifyAnswerEnvelope } from './citationVerifier.js'
import { computeTrustAssessment } from './trustAssessment.js'
import { sanitizeForProvider } from './egressSanitizer.js'
import { normalizeAnswerEnvelope, parseAnswerEnvelope } from './provider/normalize.js'

const TRANSITIONS = Object.freeze({
  received: new Set(['routing']),
  routing: new Set(['planning', 'completed', 'failed', 'cancelled']),
  planning: new Set(['executing', 'failed', 'cancelled']),
  executing: new Set(['verifying', 'partial', 'failed', 'cancelled']),
  verifying: new Set(['completed', 'partial', 'failed', 'cancelled']),
  completed: new Set(),
  partial: new Set(),
  failed: new Set(),
  cancelled: new Set()
})

const DEFAULT_LIMITS = Object.freeze({
  maxPlanSteps: 8,
  maxToolCalls: 12,
  maxReplans: 2,
  maxParallelReads: 3,
  maxElapsedMs: 240000,
  maxOutputBytes: 65536,
  answerReserveTokens: 4096
})

function checkTransition(from, to) {
  const allowed = TRANSITIONS[from]
  if (!allowed || !allowed.has(to)) {
    throw new AgentError(
      AGENT_ERROR_CODES.RUN_CONFLICT,
      `非法状态转换：${from} → ${to}`,
      { statusCode: 409, details: { from, to } }
    )
  }
}

function isCancelled(signal) {
  return Boolean(signal?.aborted)
}

function classifyModelStatus(toolResults) {
  const statuses = toolResults
    .map((r) => r?.result?.modelStatus)
    .filter(Boolean)
  if (statuses.includes('disabled')) return 'disabled'
  if (statuses.includes('research')) return 'research'
  if (statuses.some((s) => s === 'qualified')) return 'qualified'
  return 'research'
}

function envelopeFromClarification(clarification) {
  return {
    answer: clarification || '无法识别分析意图，请补充事故 ID、事故描述或情景类型。',
    claims: [],
    limitations: ['intent-clarification-required'],
    advisory: true
  }
}

export function createAgentOrchestrator({
  repository,
  providerResolver,
  contextBuilder,
  intentRouter,
  playbookRegistry,
  executor,
  now = () => new Date().toISOString(),
  limits = {}
} = {}) {
  if (!repository || typeof repository.getOwnedRun !== 'function') throw new TypeError('repository is required')
  if (!providerResolver || typeof providerResolver !== 'function') throw new TypeError('providerResolver is required')
  if (!intentRouter || typeof intentRouter.route !== 'function') throw new TypeError('intentRouter is required')
  if (!playbookRegistry || typeof playbookRegistry.get !== 'function') throw new TypeError('playbookRegistry is required')
  if (!executor || typeof executor.execute !== 'function') throw new TypeError('executor is required')

  const effectiveLimits = Object.freeze({ ...DEFAULT_LIMITS, ...limits })

  function emit(runId, eventType, payload) {
    try { repository.appendEvent(runId, eventType, payload) } catch { /* non-fatal */ }
  }

  function transition(runId, currentStatus, to, opts = {}) {
    checkTransition(currentStatus, to)
    try {
      repository.updateRunStatus(runId, to, opts)
    } catch { /* persistence failure is non-fatal for state machine */ }
    return to
  }

  async function run({ runId, user, input, signal, evidenceIndex: initialEvidence }) {
    const startedAt = Date.now()
    const run = repository.getOwnedRun(runId, user?.id)
    const budget = { ...effectiveLimits, ...(run?.budget || {}) }
    const evidenceIndex = initialEvidence instanceof Map ? initialEvidence : new Map()
    const toolResults = []
    const executedToolResults = []
    const runLimitations = []
    let toolCallCount = 0
    let correctionAttempts = 0
    let finalEnvelope = null
    let trust = null
    let currentStatus = run?.status || 'received'

    function checkBudget() {
      if (toolCallCount >= (budget.maxToolCalls || 12)) return false
      if (Date.now() - startedAt >= (budget.maxElapsedMs || 240000)) return false
      return true
    }

    function checkAbort() {
      if (isCancelled(signal)) {
        currentStatus = transition(runId, currentStatus, 'cancelled', { cancelledAt: now() })
        emit(runId, 'run_cancelled', { reason: 'aborted' })
        return true
      }
      return false
    }

    // === received → routing ===
    if (checkAbort()) return makeResult('cancelled')
    currentStatus = transition(runId, currentStatus, 'routing')
    emit(runId, 'run_started', { runId, userId: user?.id })

    const routeInput = { message: input?.message, ...input }
    const decision = await intentRouter.route(routeInput)

    if (!decision.playbookId || decision.playbookId === 'dynamic') {
      const envelope = envelopeFromClarification(decision.clarification)
      currentStatus = transition(runId, currentStatus, 'completed', { completedAt: now() })
      emit(runId, 'run_completed', { status: 'completed', advisory: true })
      return makeResult('completed', envelope, { level: 'low', evidenceCoverage: 0, dataCompleteness: 0, toolReliability: 1, modelReleaseStatus: 'research' })
    }

    const playbook = playbookRegistry.get(decision.playbookId)
    if (!playbook) {
      const envelope = envelopeFromClarification('未找到匹配的分析流程，请澄清分析目标。')
      currentStatus = transition(runId, currentStatus, 'completed', { completedAt: now() })
      emit(runId, 'run_completed', { status: 'completed', advisory: true })
      return makeResult('completed', envelope, { level: 'low', evidenceCoverage: 0, dataCompleteness: 0, toolReliability: 1, modelReleaseStatus: 'research' })
    }

    // === routing → planning ===
    if (checkAbort()) return makeResult('cancelled')
    currentStatus = transition(runId, currentStatus, 'planning')

    let plan
    try {
      plan = playbook.buildPlan(input)
    } catch (error) {
      currentStatus = transition(runId, currentStatus, 'failed', { completedAt: now(), errorCode: error?.code || 'PLAN_BUILD_FAILED' })
      emit(runId, 'run_failed', { error: error?.message })
      return makeResult('failed', null, null, error)
    }

    if (plan.length > (budget.maxPlanSteps || 8)) {
      plan = plan.slice(0, budget.maxPlanSteps || 8)
    }

    emit(runId, 'plan_started', {
      playbookId: playbook.id,
      nodeCount: plan.length,
      allowedTools: playbook.allowedTools
    })

    // === planning → executing ===
    if (checkAbort()) return makeResult('cancelled')
    currentStatus = transition(runId, currentStatus, 'executing')

    const completedNodes = new Set()
    const nodeResults = new Map()
    let budgetExhausted = false

    while (completedNodes.size < plan.length) {
      if (checkAbort()) return makeResult('cancelled')
      if (!checkBudget()) { budgetExhausted = true; break }

      // Find ready nodes (dependencies satisfied, not yet completed)
      const ready = plan.filter((node) =>
        !completedNodes.has(node.id) &&
        node.dependsOn.every((dep) => completedNodes.has(dep))
      )
      if (ready.length === 0) break

      // Split into read (parallelizable) and compute (serial)
      const readNodes = ready.filter((node) => {
        const tool = executor && node.tool
        return isReadNode(node)
      })
      const computeNodes = ready.filter((node) => !isReadNode(node))

      // Execute read nodes in parallel up to maxParallelReads within remaining call budget
      const remainingCallBudget = Math.max(0, (budget.maxToolCalls || 12) - toolCallCount)
      const readBatch = readNodes.slice(0, Math.min(budget.maxParallelReads || 3, remainingCallBudget))

      if (readBatch.length > 0) {
        if (!checkBudget()) {
          budgetExhausted = true
          break
        }
        await Promise.all(readBatch.map((node) => executeNode(node)))
        if (checkAbort()) return makeResult('cancelled')
      }

      // Execute compute nodes serially
      for (const node of computeNodes) {
        if (!checkBudget()) { budgetExhausted = true; break }
        await executeNode(node)
        if (checkAbort()) return makeResult('cancelled')
      }

      // If we only processed read nodes and there are more ready nodes, loop again
      if (readBatch.length === 0 && computeNodes.length === 0) break
    }

    async function executeNode(node) {
      toolCallCount += 1
      const call = {
        id: `${node.id}-${toolCallCount}`,
        toolName: node.tool,
        args: node.mapArgs(input)
      }
      emit(runId, 'tool_started', { callId: call.id, toolName: node.tool, nodeId: node.id })

      const outcome = await executor.execute({
        run: { id: runId, sessionId: run?.sessionId },
        user,
        call,
        allowedTools: playbook.allowedTools,
        signal,
        budget
      })

      toolResults.push(outcome)
      nodeResults.set(node.id, outcome)

      const status = outcome?.result?.status
      const isConditionalUnavailable = node.conditional === true && status === 'unavailable'

      if (isConditionalUnavailable) {
        // Condition node tool unavailable: skip and record limitation, not a failure.
        const reason = outcome?.result?.limitations?.[0] || `工具 ${node.tool} 不可用，已跳过分析节点。`
        runLimitations.push(reason)
        emit(runId, 'tool_skipped', { callId: call.id, toolName: node.tool, nodeId: node.id, reason })
      } else {
        executedToolResults.push(outcome)
        // Add evidence to index
        if (outcome?.result?.evidenceRefs) {
          for (const ref of outcome.result.evidenceRefs) {
            if (!evidenceIndex.has(ref)) {
              evidenceIndex.set(ref, { text: outcome.result.data, source: node.tool })
            }
          }
        }
      }

      emit(runId, 'tool_completed', {
        callId: call.id,
        toolName: node.tool,
        nodeId: node.id,
        status: outcome.result.status,
        conditional: node.conditional === true ? true : undefined
      })
      completedNodes.add(node.id)
    }

    // === executing → verifying ===
    if (checkAbort()) return makeResult('cancelled')
    currentStatus = transition(runId, currentStatus, 'verifying')

    // Ask provider for the answer envelope
    const provider = providerResolver(run)
    let envelope = null
    const maxCorrections = 1

    async function requestEnvelope(extraMessages = []) {
      const effectiveEgressMode = provider?.local ? 'local-raw' : 'cloud-redacted'
      const context = contextBuilder?.build
        ? await contextBuilder.build({
          sessionId: run?.sessionId,
          userMessage: input,
          evidenceIndex,
          toolResults,
          egressMode: effectiveEgressMode
        })
        : { messages: [], budget: {} }

      const rawUserPayload = {
        input,
        toolResults: toolResults.map((r) => ({
          status: r.result.status,
          data: r.result.data,
          evidenceRefs: r.result.evidenceRefs
        }))
      }
      const userContent = sanitizeForProvider(rawUserPayload, { mode: effectiveEgressMode })

      const messages = [
        ...(context.messages || []),
        {
          role: 'system',
          content: {
            rules: '只引用当前运行证据索引中的证据。事实必须有证据，推断必须有方法和模型。请仅返回符合 Answer Envelope 结构的 JSON：{"answer": string, "claims": [{"id": string, "text": string, "kind": "fact"|"inference"|"recommendation", "evidenceRefs": string[], "method"?: string, "model"?: string}], "limitations": string[], "advisory": boolean}。'
          }
        },
        {
          role: 'user',
          content: userContent
        },
        ...extraMessages
      ]

      let collected = null
      let textBuffer = ''
      try {
        const stream = provider.createResponse({
          messages,
          tools: [],
          signal,
          metadata: {
            phase: correctionAttempts > 0 ? 'correction' : 'answer',
            expectEnvelope: true
          }
        })
        for await (const event of stream) {
          if (event?.type === 'text_delta' && typeof event.delta === 'string') {
            textBuffer += event.delta
          } else if (event?.type === 'provider_error') {
            throw new AgentError(
              event.code || AGENT_ERROR_CODES.PROVIDER_UNAVAILABLE,
              event.message || 'Provider 请求失败。',
              { statusCode: 503 }
            )
          } else if (event?.type === 'response_completed' && event.envelope) {
            collected = normalizeAnswerEnvelope(event.envelope) || event.envelope
          }
        }
        if (!collected && textBuffer.trim()) {
          collected = parseAnswerEnvelope(textBuffer, { allowPlainTextFallback: true })
        }
      } catch (error) {
        if (isCancelled(signal)) {
          currentStatus = transition(runId, currentStatus, 'cancelled', { cancelledAt: now() })
          emit(runId, 'run_cancelled', { reason: 'aborted' })
          throw new AgentError(AGENT_ERROR_CODES.RUN_CANCELLED, '运行已取消。', { statusCode: 499 })
        }
        throw error
      }
      return collected
    }

    try {
      envelope = await requestEnvelope()
    } catch (error) {
      if (error?.code === AGENT_ERROR_CODES.RUN_CANCELLED) return makeResult('cancelled')
      currentStatus = transition(runId, currentStatus, 'failed', { completedAt: now(), errorCode: error?.code || 'PROVIDER_ERROR' })
      emit(runId, 'run_failed', { error: error?.message })
      return makeResult('failed', null, null, error)
    }

    if (!envelope) {
      envelope = { answer: '', claims: [], limitations: ['provider-returned-no-envelope'], advisory: true }
    }

    // Verify citations
    let verification = verifyAnswerEnvelope(envelope, evidenceIndex)
    finalEnvelope = envelope
    let isPartial = budgetExhausted

    if (!verification.valid && correctionAttempts < maxCorrections) {
      correctionAttempts += 1
      const correctionMessage = {
        role: 'system',
        content: {
          correction: true,
          invalidClaims: verification.invalidClaims.map((c) => c.id),
          validEvidenceRefs: Array.from(evidenceIndex.keys())
        }
      }
      try {
        const corrected = await requestEnvelope([correctionMessage])
        if (corrected) {
          finalEnvelope = corrected
          verification = verifyAnswerEnvelope(corrected, evidenceIndex)
        }
      } catch (error) {
        if (error?.code === AGENT_ERROR_CODES.RUN_CANCELLED) return makeResult('cancelled')
        // correction failed; fall through with original envelope
      }
    }

    if (!verification.valid) {
      // Remove invalid claims
      const invalidIds = new Set(verification.invalidClaims.map((c) => c.id))
      finalEnvelope = {
        ...finalEnvelope,
        claims: finalEnvelope.claims.filter((c) => !invalidIds.has(c.id)),
        limitations: [...(finalEnvelope.limitations || []), '部分声明因证据不足被移除'],
        advisory: true
      }
      isPartial = true
    }

    // Merge conditional-node limitations into the final envelope
    if (runLimitations.length > 0) {
      finalEnvelope = {
        ...finalEnvelope,
        limitations: [...(finalEnvelope.limitations || []), ...runLimitations]
      }
    }

    // Compute trust assessment
    const modelReleaseStatus = classifyModelStatus(executedToolResults)
    trust = computeTrustAssessment({
      claims: finalEnvelope.claims,
      evidenceIndex,
      toolResults: executedToolResults.map((r) => r.result),
      dataCompleteness: executedToolResults.length > 0
        ? executedToolResults.filter((r) => r.result.status === 'success').length / executedToolResults.length
        : 0,
      modelReleaseStatus
    })

    // === verifying → completed/partial ===
    const finalStatus = isPartial ? 'partial' : 'completed'
    if (checkAbort()) return makeResult('cancelled')
    currentStatus = transition(runId, currentStatus, finalStatus, {
      completedAt: now(),
      usage: { toolCalls: toolCallCount, corrections: correctionAttempts },
      trust
    })
    emit(runId, 'run_completed', {
      status: finalStatus,
      trust,
      advisory: finalEnvelope.advisory
    })

    function makeResult(status, env = null, trustVal = null, error = null) {
      return {
        status,
        envelope: env || (status === 'cancelled' ? null : finalEnvelope),
        trust: trustVal || trust,
        error,
        events: [],
        toolCallCount,
        corrections: correctionAttempts
      }
    }

    return makeResult(finalStatus, finalEnvelope, trust)
  }

  return { run }
}

function isReadNode(node) {
  // Heuristic: read tools start with accident_, retrieve_, workbench_overview, trust_, telemetry_, scenario_catalog, warnings_
  const readPrefixes = ['accident_', 'retrieve_', 'trust_', 'telemetry_', 'warnings_']
  const readExact = ['workbench_overview', 'scenario_catalog']
  if (readExact.includes(node.tool)) return true
  return readPrefixes.some((p) => node.tool.startsWith(p))
}
