import { apiJson } from './apiClient.js'

const SSE_EVENT_NAMES = [
  'run_started',
  'plan_summary',
  'tool_started',
  'tool_progress',
  'tool_completed',
  'confirmation_required',
  'answer_delta',
  'citation_update',
  'artifact_ready',
  'ui_intent',
  'run_completed',
  'run_failed',
  'run_cancelled'
]

export async function listAgentSessions() {
  return apiJson('/api/agent/sessions')
}

export async function createAgentSession(payload = {}) {
  return apiJson('/api/agent/sessions', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function updateAgentSession(sessionId, payload = {}) {
  return apiJson(`/api/agent/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

export async function deleteAgentSession(sessionId) {
  return apiJson(`/api/agent/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE'
  })
}

export async function listAgentMessages(sessionId) {
  return apiJson(`/api/agent/sessions/${encodeURIComponent(sessionId)}/messages`)
}

export async function sendAgentMessage(sessionId, payload = {}) {
  return apiJson(`/api/agent/sessions/${encodeURIComponent(sessionId)}/messages`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function cancelAgentRun(runId) {
  return apiJson(`/api/agent/runs/${encodeURIComponent(runId)}/cancel`, {
    method: 'POST'
  })
}

export async function confirmAgentTool({ runId, confirmationId, token, decision } = {}) {
  return apiJson(`/api/agent/runs/${encodeURIComponent(runId)}/confirmations`, {
    method: 'POST',
    body: JSON.stringify({ confirmationId, token, decision })
  })
}

export function subscribeAgentRun(runId, {
  afterSequence = 0,
  onEvent = null,
  onError = null,
  eventSourceFactory = null
} = {}) {
  let lastSequence = Number(afterSequence) || 0
  const factory = eventSourceFactory || ((url) => new EventSource(url, { withCredentials: true }))
  const url = `/api/agent/runs/${encodeURIComponent(runId)}/events?afterSequence=${lastSequence}`
  const source = factory(url)

  for (const name of SSE_EVENT_NAMES) {
    source.addEventListener(name, (event) => {
      let payload
      try {
        payload = JSON.parse(event.data)
      } catch {
        return
      }
      const sequence = Number(payload.sequence) || 0
      if (sequence <= lastSequence) return
      lastSequence = sequence
      if (typeof onEvent === 'function') {
        onEvent({ type: name, ...payload })
      }
    })
  }

  source.onerror = (error) => {
    if (typeof onError === 'function') onError(error)
  }

  return {
    close: () => source.close(),
    getLastSequence: () => lastSequence
  }
}
