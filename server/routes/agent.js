import { AgentError, AGENT_ERROR_CODES } from '../services/agent/errors.js'
import { createMockProvider } from '../services/agent/provider/mock.js'
import { isTerminalEventType, isTerminalRunStatus } from '../services/agent/runEventBus.js'
import { corsHeaders } from '../httpUtils.js'

const SSE_HEARTBEAT_MS = 15000

const MIME_EXT_FALLBACK = 'bin'
function extFromMime(mimeType) {
  const map = {
    'application/pdf': 'pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/json': 'json',
    'text/csv': 'csv',
    'text/plain': 'txt',
    'image/png': 'png',
    'image/svg+xml': 'svg'
  }
  return map[mimeType] || MIME_EXT_FALLBACK
}

const MOCK_CAPABILITIES = createMockProvider({ script: [] }).getCapabilities()

function toSessionResponse(session) {
  return {
    id: session.id,
    userId: session.userId,
    title: session.title,
    status: session.status,
    activeContext: session.activeContext,
    providerSnapshot: session.providerSnapshot,
    summary: session.summary,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    lastAccessedAt: session.lastAccessedAt,
    expiresAt: session.expiresAt,
    deletedAt: session.deletedAt
  }
}

function toMessageResponse(message) {
  return {
    id: message.id,
    sessionId: message.sessionId,
    sequence: message.sequence,
    role: message.role,
    content: message.content,
    tokenCount: message.tokenCount,
    createdAt: message.createdAt
  }
}

function sendAgentError(res, error, sendJson) {
  if (error instanceof AgentError) {
    sendJson(res, error.statusCode, {
      code: error.code,
      message: error.message,
      details: error.details || {}
    })
    return
  }
  throw error
}

function writeSSEEvent(res, event) {
  const lines = []
  if (event?.sequence != null) lines.push(`id: ${event.sequence}`)
  if (event?.eventType) lines.push(`event: ${event.eventType}`)
  lines.push(`data: ${JSON.stringify(event?.payload || {})}`)
  try {
    res.write(lines.join('\n') + '\n\n')
  } catch { /* client already gone */ }
}

function requireAuth(req, res, sendJson) {
  const userId = req.auth?.user?.id
  if (!userId) {
    sendJson(res, 401, { code: 'AGENT_PERMISSION_DENIED', message: '请先登录。' })
    return null
  }
  return userId
}

export default function registerAgent(router, ctx) {
  const { agent, sendJson, sendNoContent, readJsonBody } = ctx
  if (!agent) throw new TypeError('agent context is required')
  const { sessionRepo, providerRepo, coordinator, eventBus, confirmations, artifacts, executor, uiIntentRegistry } = agent

  router.post('/api/agent/sessions', async (req, res) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    try {
      const body = await readJsonBody(req)
      const session = sessionRepo.createSession({
        userId,
        title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : '新建会话',
        activeContext: body.activeContext && typeof body.activeContext === 'object' ? body.activeContext : {},
        providerSnapshot: body.providerSnapshot && typeof body.providerSnapshot === 'object' ? body.providerSnapshot : {}
      })
      sendJson(res, 201, toSessionResponse(session))
    } catch (error) {
      sendAgentError(res, error, sendJson)
    }
  })

  router.get('/api/agent/sessions', (req, res) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    try {
      const sessions = sessionRepo.listSessions(userId)
      sendJson(res, 200, { items: sessions.map(toSessionResponse) })
    } catch (error) {
      sendAgentError(res, error, sendJson)
    }
  })

  router.get('/api/agent/sessions/:id/messages', (req, res, _url, params) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    try {
      sessionRepo.requireOwnedSession(params.id, userId)
      const messages = sessionRepo.listMessages(params.id)
      sendJson(res, 200, { items: messages.map(toMessageResponse) })
    } catch (error) {
      sendAgentError(res, error, sendJson)
    }
  })

  router.patch('/api/agent/sessions/:id', async (req, res, _url, params) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    try {
      sessionRepo.requireOwnedSession(params.id, userId)
      const body = await readJsonBody(req)
      const updated = sessionRepo.updateSession(params.id, {
        title: body.title,
        status: body.status,
        summary: body.summary,
        activeContext: body.activeContext,
        providerSnapshot: body.providerSnapshot
      })
      sendJson(res, 200, toSessionResponse(updated))
    } catch (error) {
      sendAgentError(res, error, sendJson)
    }
  })

  router.delete('/api/agent/sessions/:id', (req, res, _url, params) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    try {
      sessionRepo.requireOwnedSession(params.id, userId)
      sessionRepo.softDeleteSession(params.id)
      sendNoContent(res)
    } catch (error) {
      sendAgentError(res, error, sendJson)
    }
  })

  router.post('/api/agent/sessions/:id/messages', async (req, res, _url, params) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    if (!coordinator || !eventBus) {
      sendJson(res, 503, { code: 'AGENT_UNAVAILABLE', message: 'Agent 运行时未就绪。' })
      return
    }
    try {
      const session = sessionRepo.requireOwnedSession(params.id, userId)
      const body = await readJsonBody(req)

      const text = typeof body.text === 'string'
        ? body.text
        : (typeof body.message === 'string' ? body.message : '')
      const activeContext = session.activeContext || {}
      const input = {
        message: text,
        accidentId: body.accidentId ?? activeContext.accidentId,
        scenarioType: body.scenarioType ?? activeContext.scenarioType,
        inputs: body.inputs ?? activeContext.inputs,
        description: body.description || text,
        mode: body.mode || 'standard'
      }

      const message = sessionRepo.appendMessage({
        sessionId: session.id,
        role: 'user',
        content: {
          text,
          accidentId: input.accidentId,
          scenarioType: input.scenarioType
        },
        tokenCount: Math.max(1, Math.ceil(text.length / 4))
      })

      const providerSnapshot = session.providerSnapshot || {}
      const run = sessionRepo.createRun({
        sessionId: session.id,
        userMessageId: message.id,
        providerId: body.providerId || providerSnapshot.providerId || 'mock',
        modelId: body.modelId || providerSnapshot.modelId || 'mock-1',
        mode: input.mode,
        playbookId: body.playbookId || null,
        budget: body.budget || {}
      })

      sendJson(res, 202, {
        runId: run.id,
        messageId: message.id,
        eventsUrl: `/api/agent/runs/${run.id}/events`
      })

      coordinator.start({
        runId: run.id,
        user: { id: userId, permissions: req.auth?.user?.permissions || [] },
        input,
        evidenceIndex: new Map()
      }).catch((error) => {
        console.error(`[agent] Run ${run.id} failed:`, error?.message || error)
      })
    } catch (error) {
      sendAgentError(res, error, sendJson)
    }
  })

  router.post('/api/agent/runs/:id/cancel', (req, res, _url, params) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    if (!coordinator) {
      sendJson(res, 503, { code: 'AGENT_UNAVAILABLE', message: 'Agent 运行时未就绪。' })
      return
    }
    try {
      const cancelled = coordinator.cancel(params.id, userId)
      sendJson(res, cancelled ? 202 : 200, { runId: params.id, cancelled })
    } catch (error) {
      sendAgentError(res, error, sendJson)
    }
  })

  router.get('/api/agent/runs/:id/events', (req, res, url, params) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    if (!eventBus) {
      sendJson(res, 503, { code: 'AGENT_UNAVAILABLE', message: 'Agent 运行时未就绪。' })
      return
    }
    let run
    try {
      run = sessionRepo.getOwnedRun(params.id, userId)
    } catch (error) {
      sendAgentError(res, error, sendJson)
      return
    }

    const runId = params.id
    const afterSequenceParam = url && url.searchParams ? Number.parseInt(url.searchParams.get('afterSequence') || '0', 10) || 0 : 0
    const lastEventId = Math.max(
      Number.parseInt(req.headers['last-event-id'] || '0', 10) || 0,
      afterSequenceParam
    )

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...corsHeaders()
    })

    // Replay persisted events after the supplied sequence
    const history = eventBus.replay(runId, lastEventId)
    for (const event of history) {
      writeSSEEvent(res, event)
    }

    // If the run already reached a terminal state, close the stream
    if (isTerminalRunStatus(run.status)) {
      try { res.end() } catch { /* client already gone */ }
      return
    }

    let ended = false
    let heartbeat = null

    function close() {
      if (ended) return
      ended = true
      if (heartbeat) clearInterval(heartbeat)
      if (typeof unsubscribe === 'function') unsubscribe()
      try { res.end() } catch { /* client already gone */ }
    }

    function cleanup() {
      if (ended) return
      ended = true
      if (heartbeat) clearInterval(heartbeat)
      if (typeof unsubscribe === 'function') unsubscribe()
    }

    // Subscribe to live events
    const unsubscribe = eventBus.subscribe(runId, (event) => {
      if (ended) return
      writeSSEEvent(res, event)
      if (isTerminalEventType(event.eventType)) {
        close()
      }
    })

    // Heartbeat every 15 seconds
    heartbeat = setInterval(() => {
      if (ended) return
      try { res.write(': heartbeat\n\n') } catch { close() }
    }, SSE_HEARTBEAT_MS)

    // Client disconnect — cleanup but do NOT cancel the run
    req.on('close', () => {
      cleanup()
    })
  })

  router.get('/api/agent/artifacts/:id', (req, res, _url, params) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    if (!artifacts) {
      sendJson(res, 503, { code: 'AGENT_UNAVAILABLE', message: 'Artifact 仓库未就绪。' })
      return
    }
    try {
      const artifact = artifacts.getOwnedArtifact(params.id, userId)
      const downloaded = artifacts.download(params.id)
      const data = downloaded?.data
      if (!data) {
        sendJson(res, 404, { code: AGENT_ERROR_CODES.SESSION_NOT_FOUND, message: '制品内容缺失。' })
        return
      }
      res.writeHead(200, {
        'Content-Type': artifact.mimeType || 'application/octet-stream',
        'Content-Length': Buffer.isBuffer(data) ? data.length : Buffer.byteLength(String(data)),
        'Content-Disposition': `attachment; filename="${encodeURIComponent(artifact.id)}.${extFromMime(artifact.mimeType)}"`,
        'Cache-Control': 'private, max-age=60',
        ...corsHeaders()
      })
      res.end(Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8'))
    } catch (error) {
      sendAgentError(res, error, sendJson)
    }
  })

  router.post('/api/agent/runs/:id/confirmations', async (req, res, _url, params) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    if (!confirmations || !executor) {
      sendJson(res, 503, { code: 'AGENT_UNAVAILABLE', message: '确认服务未就绪。' })
      return
    }
    try {
      const run = sessionRepo.getOwnedRun(params.id, userId)
      const body = await readJsonBody(req)
      const confirmationId = typeof body.confirmationId === 'string' ? body.confirmationId : ''
      const token = typeof body.token === 'string' ? body.token : ''
      const decision = body.decision === 'reject' ? 'reject' : 'accept'

      const confirmation = confirmations.get(confirmationId)
      if (!confirmation || confirmation.runId !== run.id) {
        sendJson(res, 404, { code: AGENT_ERROR_CODES.CONFIRMATION_REPLAYED, message: '确认不存在。' })
        return
      }

      if (decision === 'reject') {
        const rejected = confirmations.reject({ id: confirmationId, userId })
        sendJson(res, 200, { confirmationId, runId: run.id, decision: 'rejected', status: rejected.status })
        return
      }

      // 一次性消费 token 并通过执行器重放写操作（token 非法/过期/重放会被拒绝）。
      const outcome = await executor.execute({
        run: { id: run.id, sessionId: run.sessionId },
        user: { id: userId, permissions: req.auth?.user?.permissions || [] },
        call: {
          id: confirmation.toolCallId,
          toolName: confirmation.toolName,
          args: confirmation.args || {},
          confirmationToken: token,
          confirmationId
        },
        allowedTools: [confirmation.toolName],
        signal: new AbortController().signal,
        budget: {}
      })
      sendJson(res, 200, { confirmationId, runId: run.id, decision: 'accepted', result: outcome.result })
    } catch (error) {
      sendAgentError(res, error, sendJson)
    }
  })

  router.get('/api/ai/providers', (req, res) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    try {
      const profiles = providerRepo.listProfiles()
      sendJson(res, 200, { items: profiles.map(providerRepo.toPublicProfile) })
    } catch (error) {
      sendAgentError(res, error, sendJson)
    }
  })

  router.post('/api/ai/providers', async (req, res) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    try {
      const body = await readJsonBody(req)
      const profile = providerRepo.createProfile({
        name: body.name,
        providerType: body.providerType,
        baseUrl: body.baseUrl || '',
        model: body.model || '',
        apiKey: body.apiKey,
        secretRef: body.secretRef,
        capabilityOverrides: body.capabilityOverrides || {},
        isPrimary: Boolean(body.isPrimary),
        isFallback: Boolean(body.isFallback),
        enabled: body.enabled !== false
      })
      agent.providerResolverInstance?.invalidate?.()
      sendJson(res, 201, providerRepo.toPublicProfile(profile))
    } catch (error) {
      sendAgentError(res, error, sendJson)
    }
  })

  router.patch('/api/ai/providers/:id', async (req, res, _url, params) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    try {
      const body = await readJsonBody(req)
      const updated = providerRepo.updateProfile(params.id, {
        name: body.name,
        providerType: body.providerType,
        baseUrl: body.baseUrl,
        model: body.model,
        apiKey: body.apiKey,
        secretRef: body.secretRef,
        capabilityOverrides: body.capabilityOverrides,
        isPrimary: body.isPrimary === undefined ? undefined : Boolean(body.isPrimary),
        isFallback: body.isFallback === undefined ? undefined : Boolean(body.isFallback),
        enabled: body.enabled === undefined ? undefined : Boolean(body.enabled)
      })
      agent.providerResolverInstance?.invalidate?.()
      sendJson(res, 200, providerRepo.toPublicProfile(updated))
    } catch (error) {
      sendAgentError(res, error, sendJson)
    }
  })

  router.delete('/api/ai/providers/:id', (req, res, _url, params) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    try {
      const deleted = providerRepo.deleteProfile(params.id)
      if (!deleted) {
        sendJson(res, 404, { code: AGENT_ERROR_CODES.SESSION_NOT_FOUND, message: 'Provider Profile 不存在。' })
        return
      }
      agent.providerResolverInstance?.invalidate?.()
      sendNoContent(res)
    } catch (error) {
      sendAgentError(res, error, sendJson)
    }
  })

  router.post('/api/ai/providers/:id/test', async (req, res, _url, params) => {
    const userId = requireAuth(req, res, sendJson)
    if (!userId) return
    try {
      const profile = providerRepo.getProfile(params.id)
      if (!profile) {
        sendJson(res, 404, { code: AGENT_ERROR_CODES.SESSION_NOT_FOUND, message: 'Provider Profile 不存在。' })
        return
      }
      const resolver = agent.providerResolverInstance
      if (!resolver || typeof resolver.testProfile !== 'function') {
        // Resolver 未启用时回退到静态能力返回
        const capabilities = profile.providerType === 'mock'
          ? MOCK_CAPABILITIES
          : { ...MOCK_CAPABILITIES, ...(profile.capabilityOverrides || {}) }
        sendJson(res, 200, {
          reachable: false,
          providerId: profile.id,
          providerType: profile.providerType,
          model: profile.model,
          capabilities,
          hasSecret: Boolean(profile.secretRef)
        })
        return
      }
      const startedAt = Date.now()
      const result = await resolver.testProfile(params.id)
      const latencyMs = Date.now() - startedAt
      sendJson(res, 200, {
        reachable: Boolean(result.reachable),
        providerId: result.profileId,
        providerType: profile.providerType,
        model: result.model,
        capabilities: result.capabilities,
        hasSecret: Boolean(profile.secretRef),
        latencyMs
      })
    } catch (error) {
      sendAgentError(res, error, sendJson)
    }
  })
}
