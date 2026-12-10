import Ajv from 'ajv'
import { createHash } from 'node:crypto'
import { AgentError, AGENT_ERROR_CODES } from './errors.js'
import { normalizeToolResult } from './contracts.js'

const ajv = new Ajv({ allErrors: true, strict: false, coerceTypes: false })
const schemaCache = new WeakMap()

function compileInputSchema(tool) {
  const schema = tool.inputSchema
  if (!schemaCache.has(schema)) {
    schemaCache.set(schema, ajv.compile(schema))
  }
  return schemaCache.get(schema)
}

function validateInput(tool, args) {
  const validate = compileInputSchema(tool)
  if (!validate(args)) {
    const message = (validate.errors || [])
      .map((err) => `${err.instancePath || '/'}: ${err.message}`)
      .join('; ')
    throw new AgentError(
      AGENT_ERROR_CODES.TOOL_INPUT_INVALID,
      `工具 ${tool.name} 入参校验失败：${message}`,
      { details: { errors: validate.errors || [] } }
    )
  }
}

function utf8ByteLength(value) {
  return Buffer.byteLength(JSON.stringify(value ?? null), 'utf8')
}

function summarizeData(data) {
  if (data === null || data === undefined) return 'null'
  if (Array.isArray(data)) return `array[${data.length}]`
  if (typeof data === 'object') return `object{${Object.keys(data).length}}`
  return String(data).slice(0, 80)
}

function truncateIfNeeded(result, maxOutputBytes) {
  const byteLength = utf8ByteLength(result.data)
  if (byteLength <= maxOutputBytes) return result
  return {
    ...result,
    data: {
      truncated: true,
      byteLength,
      summary: summarizeData(result.data)
    }
  }
}

function hashInput(args) {
  return createHash('sha256').update(JSON.stringify(args ?? {})).digest('hex').slice(0, 16)
}

function summarizeArguments(args = {}) {
  const seen = []
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null) continue
    const text = typeof value === 'object' ? JSON.stringify(value).slice(0, 80) : String(value).slice(0, 80)
    seen.push(`${key}=${text}`)
  }
  return seen.join(' / ')
}

export function createToolExecutor({ registry, policy, sessions, audit, confirmations, artifacts: artifactsRepo, now = () => new Date().toISOString() } = {}) {
  if (!registry || typeof registry.get !== 'function') throw new TypeError('registry is required')
  if (!policy || typeof policy.authorizeOrThrow !== 'function') throw new TypeError('policy.authorizeOrThrow is required')
  if (!sessions || typeof sessions.appendEvent !== 'function') throw new TypeError('sessions.appendEvent is required')

  function execute({ run, user, call, allowedTools, signal, budget }) {
    const runId = run?.id
    const callId = call?.id
    const toolName = call?.toolName
    const args = call?.args ?? {}
    const maxOutputBytes = Math.min(Number(budget?.maxOutputBytes) || 65536, 1024 * 1024)
    const startedAt = Date.now()
    let retried = false

    function emit(eventType, payload) {
      try { sessions.appendEvent(runId, eventType, payload) } catch { /* non-fatal */ }
    }

    function writeAudit(outcome, details) {
      if (!audit || typeof audit.write !== 'function') return
      try {
        audit.write({
          action: 'agent.tool.call',
          outcome,
          details: {
            tool: details.tool,
            version: details.version,
            risk: details.risk,
            permission: details.permission,
            status: details.status,
            elapsedMs: details.elapsedMs,
            inputHash: details.inputHash,
            retried: details.retried,
            runId,
            callId
          }
        })
      } catch { /* non-fatal */ }
    }

    function failWith(error, tool) {
      const elapsedMs = Date.now() - startedAt
      const result = normalizeToolResult({
        status: 'unavailable',
        data: null,
        evidenceRefs: [],
        limitations: [error?.message || String(error)],
        modelStatus: null,
        artifacts: [],
        uiIntents: [],
        metrics: { elapsedMs },
        error: { message: error?.message || String(error), code: error?.code || 'UNAVAILABLE' }
      })
      emit('tool_completed', {
        callId, toolName, status: 'unavailable',
        errorCode: error?.code || 'UNAVAILABLE', elapsedMs
      })
      writeAudit('failure', {
        tool: toolName, version: tool?.version, risk: tool?.risk,
        permission: tool?.permission, status: 'unavailable',
        elapsedMs, inputHash: hashInput(args), retried
      })
      return { result, retried, elapsedMs }
    }

    // 1. Authorize
    let decision
    try {
      decision = policy.authorizeOrThrow({ user, toolName, allowedTools })
    } catch (error) {
      return Promise.resolve(failWith(error, null))
    }

    // 2. Resolve full tool definition from registry (decision.tool may be a summary)
    const tool = registry.get(toolName)
    if (!tool || typeof tool.handler !== 'function') {
      return Promise.resolve(failWith(
        new AgentError(AGENT_ERROR_CODES.TOOL_NOT_ALLOWED, `工具 ${toolName} 不存在。`, { statusCode: 404 }),
        null
      ))
    }

    // 3. Validate input schema
    try {
      validateInput(tool, args)
    } catch (error) {
      return Promise.resolve(failWith(error, tool))
    }

    // 3.5 Confirmation gating: write tools require a one-time confirmation before execution.
    const requiresConfirmation = tool.confirmation === 'always' || tool.confirmation === 'policy'
    if (requiresConfirmation) {
      const token = call?.confirmationToken
      if (token) {
        // 已确认：消费一次 token，非法/过期/重放则拒绝执行。
        try {
          confirmations.consume({ id: call.confirmationId, userId: user?.id, token })
        } catch (error) {
          return Promise.resolve(failWith(error, tool))
        }
      } else {
        // 未确认：先创建 pending 确认，返回 needs_confirmation，不执行领域写操作。
        try {
          const conf = confirmations.create({
            runId,
            toolCallId: callId,
            userId: user?.id,
            toolName,
            inputHash: hashInput(args),
            argumentSummary: summarizeArguments(args),
            impact: `执行 ${toolName} 操作（${tool.description}）`,
            risk: tool.risk,
            args
          })
          const result = normalizeToolResult({
            status: 'needs_confirmation',
            data: null,
            evidenceRefs: [],
            limitations: [`工具 ${toolName} 需要人工确认后才能执行。`],
            modelStatus: null,
            artifacts: [],
            uiIntents: [],
            metrics: { elapsedMs: 0 },
            error: null,
            confirmation: {
              id: conf.id,
              token: conf.token,
              toolName,
              risk: conf.risk,
              impact: conf.impact,
              argumentSummary: conf.argumentSummary,
              expiresAt: conf.expiresAt
            }
          })
          emit('confirmation_required', {
            callId, toolName, confirmationId: conf.id, token: conf.token, risk: conf.risk,
            expiresAt: conf.expiresAt, impact: conf.impact, argumentSummary: conf.argumentSummary
          })
          writeAudit('pending', {
            tool: toolName, version: tool.version, risk: tool.risk,
            permission: tool.permission, status: 'needs_confirmation',
            elapsedMs: 0, inputHash: hashInput(args), retried
          })
          return { result, retried: false, elapsedMs: 0 }
        } catch (error) {
          return Promise.resolve(failWith(error, tool))
        }
      }
    }

    // 4. Emit tool_started
    emit('tool_started', {
      callId, toolName, version: tool.version, risk: tool.risk, argsHash: hashInput(args)
    })

    const runSignal = signal || new AbortController().signal
    const maxRetries = Number(tool.execution?.maxRetries) || 0
    const timeoutMs = Number(tool.execution?.timeoutMs) || 15000

    function runOnce(attempt) {
      // Early cancellation check
      if (runSignal?.aborted) {
        return Promise.reject(new AgentError(
          AGENT_ERROR_CODES.RUN_CANCELLED,
          `运行已取消，工具 ${toolName} 中止。`,
          { statusCode: 499 }
        ))
      }

      const controller = new AbortController()
      function onRunAbort() { controller.abort() }
      runSignal.addEventListener('abort', onRunAbort, { once: true })

      let timer = null
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort()
          reject(new AgentError(
            AGENT_ERROR_CODES.TOOL_TIMEOUT,
            `工具 ${toolName} 执行超时（${timeoutMs}ms）。`,
            { statusCode: 504 }
          ))
        }, timeoutMs)
      })

      const toolContext = {
        signal: controller.signal,
        userId: user?.id,
        sessionId: run?.sessionId,
        runId,
        callId
      }

      const handlerPromise = Promise.resolve()
        .then(() => tool.handler(args, toolContext))

      return Promise.race([handlerPromise, timeoutPromise])
        .finally(() => {
          if (timer) clearTimeout(timer)
          runSignal.removeEventListener('abort', onRunAbort)
        })
        .catch((error) => {
          // Classify the error
          if (runSignal?.aborted) {
            throw new AgentError(
              AGENT_ERROR_CODES.RUN_CANCELLED,
              `运行已取消，工具 ${toolName} 中止。`,
              { statusCode: 499 }
            )
          }
          if (error?.code === AGENT_ERROR_CODES.TOOL_TIMEOUT) throw error
          if (controller.signal.aborted) {
            throw new AgentError(
              AGENT_ERROR_CODES.TOOL_TIMEOUT,
              `工具 ${toolName} 执行超时。`,
              { statusCode: 504 }
            )
          }
          throw error
        })
        .catch((error) => {
          // Retry policy: only for idempotent tools, only on transient errors
          if (
            attempt < maxRetries &&
            !runSignal?.aborted &&
            error?.code !== AGENT_ERROR_CODES.TOOL_TIMEOUT &&
            error?.code !== AGENT_ERROR_CODES.RUN_CANCELLED
          ) {
            return null // signal retry needed
          }
          throw error
        })
    }

    return Promise.resolve()
      .then(() => runOnce(0))
      .then((result) => {
        if (result === null) {
          retried = true
          return runOnce(1).then((r) => {
            if (r === null) {
              throw new AgentError(AGENT_ERROR_CODES.TOOL_UNAVAILABLE, `工具 ${toolName} 重试后仍失败。`)
            }
            return r
          })
        }
        return result
      })
      .then((rawResult) => {
        const normalized = normalizeToolResult(rawResult || {})
        const truncated = truncateIfNeeded(normalized, maxOutputBytes)
        const elapsedMs = Date.now() - startedAt
        truncated.metrics = { elapsedMs }
        // Persist any artifacts produced by a write tool (Phase 4 受控操作)。
        if (Array.isArray(truncated.artifacts) && truncated.artifacts.length > 0 && artifactsRepo) {
          const persisted = []
          for (const artifact of truncated.artifacts) {
            try {
              const saved = artifactsRepo.create({
                runId,
                kind: artifact.kind,
                mimeType: artifact.mimeType,
                data: artifact.data,
                metadata: artifact.metadata || {}
              })
              persisted.push({ id: saved.id, kind: saved.kind, mimeType: saved.mimeType, size: saved.size, metadata: saved.metadata })
            } catch { /* persistence failure is non-fatal; keep the raw artifact */ }
          }
          truncated.artifacts = persisted
        }
        emit('tool_completed', {
          callId, toolName, status: truncated.status, elapsedMs,
          truncated: truncated.data?.truncated === true
        })
        writeAudit('success', {
          tool: toolName, version: tool.version, risk: tool.risk,
          permission: tool.permission, status: truncated.status,
          elapsedMs, inputHash: hashInput(args), retried
        })
        return { result: truncated, retried, elapsedMs }
      })
      .catch((error) => failWith(error, tool))
  }

  return { execute }
}
