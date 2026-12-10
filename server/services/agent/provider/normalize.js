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
