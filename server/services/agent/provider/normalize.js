const ALLOWED_EVENT_TYPES = new Set([
  'response_started',
  'text_delta',
  'tool_call_started',
  'tool_call_delta',
  'tool_call_completed',
  'usage',
  'response_completed',
  'provider_error'
])

const ALLOWED_CLAIM_KINDS = new Set(['fact', 'inference', 'recommendation'])

export function parseLooseJson(text) {
  if (typeof text !== 'string') return null
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    const fenced = trimmed.match(/```json\s*([\s\S]*?)```/i) || trimmed.match(/```\s*([\s\S]*?)```/i)
    if (fenced?.[1]) {
      try {
        return JSON.parse(fenced[1].trim())
      } catch {
        // continue to brace extraction
      }
    }
    const firstBrace = trimmed.indexOf('{')
    const lastBrace = trimmed.lastIndexOf('}')
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

export function normalizeAnswerEnvelope(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  if (typeof raw.answer !== 'string') return null

  const claims = Array.isArray(raw.claims)
    ? raw.claims
      .filter((claim) => claim && typeof claim === 'object' && typeof claim.text === 'string')
      .map((claim, index) => {
        const normalized = {
          id: typeof claim.id === 'string' && claim.id.trim() ? claim.id.trim() : `c${index + 1}`,
          text: claim.text,
          kind: ALLOWED_CLAIM_KINDS.has(claim.kind) ? claim.kind : 'fact',
          evidenceRefs: Array.isArray(claim.evidenceRefs)
            ? claim.evidenceRefs.map((ref) => String(ref)).filter(Boolean)
            : []
        }
        if (typeof claim.method === 'string' && claim.method.trim()) normalized.method = claim.method.trim()
        if (typeof claim.model === 'string' && claim.model.trim()) normalized.model = claim.model.trim()
        return normalized
      })
    : []

  const limitations = Array.isArray(raw.limitations)
    ? raw.limitations.map((item) => String(item)).filter(Boolean)
    : []

  return {
    answer: raw.answer,
    claims,
    limitations,
    advisory: Boolean(raw.advisory)
  }
}

export function parseAnswerEnvelope(rawText, { allowPlainTextFallback = false } = {}) {
  if (typeof rawText !== 'string') return null
  const trimmed = rawText.trim()
  if (!trimmed) return null

  const parsed = parseLooseJson(trimmed)
  const normalized = normalizeAnswerEnvelope(parsed)
  if (normalized) return normalized

  if (allowPlainTextFallback) {
    return {
      answer: trimmed,
      claims: [],
      limitations: ['provider-output-unstructured'],
      advisory: true
    }
  }
  return null
}

export function assertProviderEvent(event) {
  if (!event || typeof event !== 'object') {
    throw new TypeError('Provider event must be a non-null object.')
  }
  const type = event.type
  if (typeof type !== 'string' || !ALLOWED_EVENT_TYPES.has(type)) {
    throw new TypeError(`Unsupported provider event type: ${type}`)
  }
}

export const PROVIDER_EVENT_TYPES = ALLOWED_EVENT_TYPES

export async function collectProviderResponse(iterable) {
  const result = {
    text: '',
    toolCalls: [],
    usage: null,
    finishReason: null,
    error: null
  }

  const pendingCalls = new Map()

  for await (const event of iterable) {
    if (!event || typeof event !== 'object') continue
    assertProviderEvent(event)

    switch (event.type) {
      case 'text_delta':
        if (typeof event.delta === 'string') result.text += event.delta
        break

      case 'tool_call_started': {
        const callId = String(event.callId || '')
        if (!callId) break
        pendingCalls.set(callId, {
          callId,
          toolName: event.toolName || '',
          arguments: null
        })
        break
      }

      case 'tool_call_completed': {
        const callId = String(event.callId || '')
        const pending = pendingCalls.get(callId)
        if (!pending) {
          // completed without started — create on the fly
          pendingCalls.set(callId, {
            callId,
            toolName: event.toolName || '',
            arguments: null
          })
        }
        const call = pendingCalls.get(callId)
        const rawArgs = event.arguments
        if (typeof rawArgs === 'string' && rawArgs.length > 0) {
          try {
            call.arguments = JSON.parse(rawArgs)
          } catch {
            call.arguments = rawArgs
          }
        } else if (rawArgs && typeof rawArgs === 'object') {
          call.arguments = rawArgs
        }
        break
      }

      case 'usage':
        if (event.usage && typeof event.usage === 'object') {
          result.usage = { ...event.usage }
        }
        break

      case 'response_completed':
        result.finishReason = event.finishReason || 'stop'
        if (event.usage && typeof event.usage === 'object' && !result.usage) {
          result.usage = { ...event.usage }
        }
        break

      case 'provider_error':
        result.finishReason = 'error'
        result.error = {
          code: event.code || 'AGENT_PROVIDER_UNAVAILABLE',
          message: event.message || 'Provider error'
        }
        break

      default:
        // response_started, tool_call_delta — no collection action needed
        break
    }
  }

  // Finalize tool calls — only include calls that were completed (have arguments set)
  for (const call of pendingCalls.values()) {
    if (call.arguments !== null) {
      result.toolCalls.push(call)
    }
  }

  return result
}
