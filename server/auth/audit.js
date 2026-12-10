const SECRET_KEY_PATTERN = /password|token|cookie|csrf|api.?key|authorization|secret/i
const MAX_DETAIL_LENGTH = 8 * 1024

function redact(value, seen = new WeakSet()) {
  if (Array.isArray(value)) return value.map((item) => redact(item, seen))
  if (!value || typeof value !== 'object') return value
  if (seen.has(value)) return '[Circular]'
  seen.add(value)
  const result = {}
  for (const [key, child] of Object.entries(value)) {
    result[key] = SECRET_KEY_PATTERN.test(key) ? '[REDACTED]' : redact(child, seen)
  }
  return result
}

function detailJson(details) {
  const serialized = JSON.stringify(redact(details && typeof details === 'object' ? details : {}))
  if (serialized.length <= MAX_DETAIL_LENGTH) return serialized
  return JSON.stringify({ truncated: true, preview: serialized.slice(0, MAX_DETAIL_LENGTH - 40) })
}

export function createAuditLogger(db, { now = () => new Date().toISOString() } = {}) {
  const insert = db.prepare(`
    INSERT INTO audit_logs (
      user_id, username_snapshot, action, target_type, target_id,
      outcome, request_id, detail_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  return Object.freeze({
    write(entry = {}) {
      const outcome = ['success', 'denied', 'failed'].includes(entry.outcome) ? entry.outcome : 'failed'
      return insert.run(
        entry.userId == null ? null : String(entry.userId),
        String(entry.username || ''),
        String(entry.action || 'unknown'),
        String(entry.targetType || ''),
        String(entry.targetId || ''),
        outcome,
        String(entry.requestId || ''),
        detailJson(entry.details),
        now()
      )
    }
  })
}

export { redact as redactAuditDetails }

