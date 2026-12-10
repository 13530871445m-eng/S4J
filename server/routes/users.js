import { randomBytes } from 'node:crypto'

import { hasPermission } from '../auth/permissions.js'

function requestId(req) {
  return String(req.headers?.['x-request-id'] || '')
}

function defaultTemporaryPassword() {
  return `Tmp-${randomBytes(12).toString('base64url')}-A9!`
}

function canManage(req) {
  return hasPermission(req.auth?.user, 'users.manage')
}

function writeAudit(audit, req, entry) {
  audit.write({
    userId: req.auth?.user?.id || null,
    username: req.auth?.user?.username || '',
    requestId: requestId(req),
    ...entry
  })
}

function sendRepositoryError(sendJson, res, error) {
  const status = {
    USERNAME_CONFLICT: 409,
    USER_NOT_FOUND: 404,
    INVALID_ROLE: 400,
    INVALID_USERNAME: 400,
    WEAK_PASSWORD: 400
  }[error.code] || 500
  sendJson(res, status, { message: status === 500 ? '用户操作失败。' : error.message })
}

export default function registerUsers(router, {
  users,
  sessions,
  audit,
  sendJson,
  readJsonBody,
  temporaryPassword = defaultTemporaryPassword
}) {
  function requireManagement(req, res, action) {
    if (canManage(req)) return true
    writeAudit(audit, req, {
      action,
      targetType: 'user',
      outcome: 'denied',
      details: { reason: 'missing-permission' }
    })
    sendJson(res, req.auth?.user ? 403 : 401, { message: req.auth?.user ? '权限不足。' : '请先登录。' })
    return false
  }

  router.get('/api/users', (req, res) => {
    if (!requireManagement(req, res, 'users.list')) return
    sendJson(res, 200, { items: users.listUsers() })
  })

  router.post('/api/users', async (req, res) => {
    if (!requireManagement(req, res, 'users.create')) return
    const body = await readJsonBody(req)
    try {
      const user = await users.createUser({ ...body, mustChangePassword: body.mustChangePassword !== false })
      writeAudit(audit, req, {
        action: 'users.create',
        targetType: 'user',
        targetId: user.id,
        outcome: 'success',
        details: { username: user.username, roleId: user.roleId }
      })
      sendJson(res, 201, { user })
    } catch (error) {
      writeAudit(audit, req, {
        action: 'users.create',
        targetType: 'user',
        outcome: 'failed',
        details: { reason: error.code || 'unknown', username: body.username }
      })
      sendRepositoryError(sendJson, res, error)
    }
  })

  router.patch('/api/users/:id', async (req, res, _url, params) => {
    if (!requireManagement(req, res, 'users.update')) return
    const body = await readJsonBody(req)
    const previous = users.findById(params.id)
    try {
      const user = users.updateUser(params.id, body)
      if (!previous || previous.roleId !== user.roleId || previous.isActive !== user.isActive) {
        sessions.revokeUserSessions(user.id)
      }
      writeAudit(audit, req, {
        action: 'users.update',
        targetType: 'user',
        targetId: user.id,
        outcome: 'success',
        details: { roleId: user.roleId, isActive: user.isActive }
      })
      sendJson(res, 200, { user })
    } catch (error) {
      writeAudit(audit, req, {
        action: 'users.update',
        targetType: 'user',
        targetId: params.id,
        outcome: 'failed',
        details: { reason: error.code || 'unknown' }
      })
      sendRepositoryError(sendJson, res, error)
    }
  })

  router.post('/api/users/:id/reset-password', async (req, res, _url, params) => {
    if (!requireManagement(req, res, 'users.password.reset')) return
    const nextPassword = temporaryPassword()
    try {
      const user = await users.setPassword(params.id, nextPassword, { mustChangePassword: true })
      sessions.revokeUserSessions(user.id)
      writeAudit(audit, req, {
        action: 'users.password.reset',
        targetType: 'user',
        targetId: user.id,
        outcome: 'success'
      })
      sendJson(res, 200, { user, temporaryPassword: nextPassword })
    } catch (error) {
      writeAudit(audit, req, {
        action: 'users.password.reset',
        targetType: 'user',
        targetId: params.id,
        outcome: 'failed',
        details: { reason: error.code || 'unknown' }
      })
      sendRepositoryError(sendJson, res, error)
    }
  })

  router.post('/api/users/:id/revoke-sessions', (req, res, _url, params) => {
    if (!requireManagement(req, res, 'users.sessions.revoke')) return
    const user = users.findById(params.id)
    if (!user) {
      sendJson(res, 404, { message: '用户不存在。' })
      return
    }
    sessions.revokeUserSessions(user.id)
    writeAudit(audit, req, {
      action: 'users.sessions.revoke',
      targetType: 'user',
      targetId: user.id,
      outcome: 'success'
    })
    sendJson(res, 200, { ok: true })
  })
}

export { defaultTemporaryPassword }
