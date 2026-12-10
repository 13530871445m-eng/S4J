import { hasPermission } from '../auth/permissions.js'

function parseDetails(value) {
  try {
    return JSON.parse(value || '{}')
  } catch {
    return { invalid: true }
  }
}

function mapRow(row) {
  return {
    id: row.id,
    userId: row.user_id || null,
    username: row.username_snapshot,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    outcome: row.outcome,
    requestId: row.request_id,
    details: parseDetails(row.detail_json),
    createdAt: row.created_at
  }
}

export default function registerAudit(router, { db, sendJson }) {
  router.get('/api/audit-logs', (req, res, url) => {
    if (!hasPermission(req.auth?.user, 'audit.read')) {
      sendJson(res, req.auth?.user ? 403 : 401, { message: req.auth?.user ? '权限不足。' : '请先登录。' })
      return
    }
    const pagination = router.parsePagination(url)
    const limit = pagination.limit || 100
    const rows = db.prepare(`
      SELECT * FROM audit_logs
      ORDER BY id DESC
      LIMIT ? OFFSET ?
    `).all(limit, pagination.offset)
    sendJson(res, 200, {
      items: rows.map(mapRow),
      offset: pagination.offset,
      limit,
      total: db.prepare('SELECT COUNT(*) count FROM audit_logs').get().count
    })
  })
}
