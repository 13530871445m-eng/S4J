import { AgentError, AGENT_ERROR_CODES } from './errors.js'

const SECRET_KEY_RE = /password|token|cookie|csrf|api.?key|authorization|secret/i
const ORGANIZATION_KEY_RE = /^涉事单位$|^单位名称$|^企业名称$/
const LOCATION_KEY_RE = /^详细地址$|^地址$|^省份$|^市$|^县$/
const PERSON_KEY_RE = /^姓名$|^责任人$/
const URL_KEY_RE = /^网址$|^url$/i

const INLINE_BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]{8,}\b/gi
const INLINE_SK_KEY_RE = /\bsk-[A-Za-z0-9_-]{12,}\b/g

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

const REDACTION_MARKERS = Object.freeze({
  secret: '[REDACTED_SECRET]',
  organization: '[REDACTED_ORGANIZATION]',
  location: '[REDACTED_LOCATION]',
  person: '[REDACTED_PERSON]',
  url: '[REDACTED_URL]'
})

export function isLoopbackUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false
  try {
    const parsed = new URL(rawUrl.trim())
    const host = parsed.hostname.toLowerCase()
    return LOOPBACK_HOSTS.has(host)
  } catch {
    return false
  }
}

export function resolveTransportEgressMode({
  providerType = '',
  baseUrl = '',
  requestedMode,
  env = process.env
} = {}) {
  const configuredMode = String(requestedMode || env?.S4J_EGRESS_MODE || 'cloud-redacted').trim() || 'cloud-redacted'
  const effectiveBaseUrl = baseUrl || (providerType === 'ollama' ? 'http://127.0.0.1:11434/v1' : '')
  const isLocal = providerType === 'mock' || (providerType === 'ollama' && isLoopbackUrl(effectiveBaseUrl))

  if (isLocal) {
    if (configuredMode === 'local-raw' || configuredMode === 'cloud-blocked') {
      return 'local-raw'
    }
    return configuredMode
  }

  if (configuredMode === 'cloud-blocked') {
    return 'cloud-blocked'
  }
  return 'cloud-redacted'
}

function redactKey(key) {
  if (typeof key !== 'string') return null
  if (SECRET_KEY_RE.test(key)) return REDACTION_MARKERS.secret
  if (ORGANIZATION_KEY_RE.test(key)) return REDACTION_MARKERS.organization
  if (LOCATION_KEY_RE.test(key)) return REDACTION_MARKERS.location
  if (PERSON_KEY_RE.test(key)) return REDACTION_MARKERS.person
  if (URL_KEY_RE.test(key)) return REDACTION_MARKERS.url
  return null
}

function sanitizeString(value) {
  const trimmed = value.trim()
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      const parsed = JSON.parse(trimmed)
      if (parsed && typeof parsed === 'object') {
        return JSON.stringify(sanitizeValue(parsed))
      }
    } catch {
      // Not valid JSON; fall through to inline secret scrubbing.
    }
  }
  return value
    .replace(INLINE_BEARER_RE, `Bearer ${REDACTION_MARKERS.secret}`)
    .replace(INLINE_SK_KEY_RE, REDACTION_MARKERS.secret)
}

export function sanitizeForProvider(value, { mode } = {}) {
  if (mode === 'local-raw') return value
  if (mode === 'cloud-blocked') {
    throw new AgentError(
      AGENT_ERROR_CODES.EGRESS_BLOCKED,
      '当前项目禁止云端调用，无法发送数据到云 Provider。',
      { statusCode: 403 }
    )
  }
  return sanitizeValue(value)
}

function sanitizeValue(value) {
  if (value === null || value === undefined) return value
  if (typeof value === 'string') return sanitizeString(value)
  if (Array.isArray(value)) return value.map(sanitizeValue)
  if (typeof value === 'object') {
    const result = {}
    for (const [key, val] of Object.entries(value)) {
      const marker = redactKey(key)
      if (marker) {
        result[key] = marker
      } else {
        result[key] = sanitizeValue(val)
      }
    }
    return result
  }
  return value
}

export function sanitizeMessagesForTransport(messages = [], {
  providerType = '',
  baseUrl = '',
  egressMode,
  env = process.env
} = {}) {
  const mode = resolveTransportEgressMode({
    providerType,
    baseUrl,
    requestedMode: egressMode,
    env
  })
  if (mode === 'cloud-blocked') {
    // Triggers standardized EGRESS_BLOCKED error even when messages is empty.
    sanitizeForProvider({}, { mode })
  }
  if (!Array.isArray(messages)) return []
  if (mode === 'local-raw') return messages
  return messages.map((message) => {
    if (!message || typeof message !== 'object') return message
    return {
      ...message,
      content: sanitizeForProvider(message.content, { mode })
    }
  })
}

export function describeEgressPayload(value, { mode } = {}) {
  const sanitized = sanitizeForProvider(value, { mode })
  const fields = []
  for (const [key, val] of Object.entries(sanitized || {})) {
    fields.push({ key, redacted: typeof val === 'string' && val.startsWith('[REDACTED_') })
  }
  return { fields, mode }
}
