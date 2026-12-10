import { AgentError, AGENT_ERROR_CODES } from './errors.js'

const SECRET_KEY_RE = /password|token|cookie|csrf|api.?key|authorization|secret/i
const ORGANIZATION_KEY_RE = /^涉事单位$|^单位名称$|^企业名称$/
const LOCATION_KEY_RE = /^详细地址$|^地址$|^省份$|^市$|^县$/
const PERSON_KEY_RE = /^姓名$|^责任人$/
const URL_KEY_RE = /^网址$|^url$/i

const REDACTION_MARKERS = Object.freeze({
  secret: '[REDACTED_SECRET]',
  organization: '[REDACTED_ORGANIZATION]',
  location: '[REDACTED_LOCATION]',
  person: '[REDACTED_PERSON]',
  url: '[REDACTED_URL]'
})

function redactKey(key) {
  if (typeof key !== 'string') return null
  if (SECRET_KEY_RE.test(key)) return REDACTION_MARKERS.secret
  if (ORGANIZATION_KEY_RE.test(key)) return REDACTION_MARKERS.organization
  if (LOCATION_KEY_RE.test(key)) return REDACTION_MARKERS.location
  if (PERSON_KEY_RE.test(key)) return REDACTION_MARKERS.person
  if (URL_KEY_RE.test(key)) return REDACTION_MARKERS.url
  return null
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

export function describeEgressPayload(value, { mode } = {}) {
  const sanitized = sanitizeForProvider(value, { mode })
  const fields = []
  for (const [key, val] of Object.entries(sanitized || {})) {
    fields.push({ key, redacted: typeof val === 'string' && val.startsWith('[REDACTED_') })
  }
  return { fields, mode }
}
