import { verifyPassword, validatePasswordPolicy } from '../auth/password.js'
import { serializeExpiredSessionCookie } from '../auth/session.js'

const INVALID_LOGIN_MESSAGE = '用户名或密码不正确。'

function requestId(req) {
  return String(req.headers?.['x-request-id'] || '')
}

function setCookie(res, value) {
  if (typeof res.setHeader === 'function') res.setHeader('Set-Cookie', value)
}

function auditLogin(audit, req, user, username, outcome, details = {}) {
  audit.write({
    userId: user?.id || null,
    username: user?.username || String(username || '').trim().toLowerCase(),
    action: 'auth.login',
    targetType: 'user',
    targetId: user?.id || '',
    outcome,
    requestId: requestId(req),
    details
  })
}

function sessionPayload(user, csrfToken, expiresAt) {
  return {
    user,
    permissions: user.permissions,
    csrfToken,
    expiresAt,
    mustChangePassword: user.mustChangePassword
  }
}

export default function registerAuth(router, {
  users,
  sessions,
  audit,
  sendJson,
  readJsonBody,
  loginRateLimiter = null,
  recoveryRateLimiter = null,
  now = () => new Date().toISOString()
}) {
  router.post('/api/auth/login', async (req, res) => {
    if (loginRateLimiter) {
      let allowed = false
      loginRateLimiter(req, res, () => { allowed = true })
      if (!allowed) return
    }
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      auditLogin(audit, req, null, '', 'failed', { reason: 'invalid-json' })
      sendJson(res, 400, { message: error.message })
      return
    }

    const username = String(body.username || '').trim().toLowerCase()
    const password = String(body.password || '')
    const authUser = users.findAuthByUsername(username)
    if (!authUser || !authUser.isActive) {
      auditLogin(audit, req, authUser, username, 'failed', { reason: 'invalid-credentials' })
      sendJson(res, 401, { message: INVALID_LOGIN_MESSAGE })
      return
    }

    if (authUser.lockedUntil && Date.parse(authUser.lockedUntil) > Date.parse(now())) {
      auditLogin(audit, req, authUser, username, 'denied', { reason: 'account-locked' })
      sendJson(res, 423, { message: '账号已临时锁定，请稍后重试。', lockedUntil: authUser.lockedUntil })
      return
    }

    const verified = await verifyPassword(password, {
      hash: authUser.passwordHash,
      salt: authUser.passwordSalt,
      params: authUser.passwordParams
    })
    if (!verified) {
      users.recordLoginFailure(authUser.id)
      auditLogin(audit, req, authUser, username, 'failed', { reason: 'invalid-credentials' })
      sendJson(res, 401, { message: INVALID_LOGIN_MESSAGE })
      return
    }

    users.recordLoginSuccess(authUser.id)
    const user = users.findById(authUser.id)
    const created = sessions.create(user, req)
    setCookie(res, created.cookie)
    auditLogin(audit, req, user, username, 'success')
    sendJson(res, 200, sessionPayload(user, created.csrfToken, created.session.expiresAt))
  })

  router.get('/api/auth/me', (req, res) => {
    if (!req.auth?.user || !req.auth?.session?.id) {
      sendJson(res, 401, { message: '请先登录。' })
      return
    }
    const csrfToken = sessions.rotateCsrf(req.auth.session.id)
    if (!csrfToken) {
      sendJson(res, 401, { message: '登录会话已失效。' })
      return
    }
    sendJson(res, 200, sessionPayload(req.auth.user, csrfToken, req.auth.session.expiresAt))
  })

  router.post('/api/auth/logout', (req, res) => {
    if (req.auth?.session?.id) sessions.revoke(req.auth.session.id)
    setCookie(res, serializeExpiredSessionCookie({ secure: Boolean(req.socket?.encrypted) }))
    audit.write({
      userId: req.auth?.user?.id || null,
      username: req.auth?.user?.username || '',
      action: 'auth.logout',
      targetType: 'session',
      targetId: req.auth?.session?.id || '',
      outcome: 'success',
      requestId: requestId(req)
    })
    sendJson(res, 200, { ok: true })
  })

  router.post('/api/auth/change-password', async (req, res) => {
    if (!req.auth?.user) {
      sendJson(res, 401, { message: '请先登录。' })
      return
    }
    const body = await readJsonBody(req)
    const authUser = users.findAuthByUsername(req.auth.user.username)
    const verified = authUser && await verifyPassword(String(body.currentPassword || ''), {
      hash: authUser.passwordHash,
      salt: authUser.passwordSalt,
      params: authUser.passwordParams
    })
    if (!verified) {
      audit.write({
        userId: req.auth.user.id,
        username: req.auth.user.username,
        action: 'auth.password.change',
        targetType: 'user',
        targetId: req.auth.user.id,
        outcome: 'failed',
        requestId: requestId(req),
        details: { reason: 'invalid-current-password' }
      })
      sendJson(res, 400, { message: '当前密码不正确。' })
      return
    }

    try {
      await users.setPassword(req.auth.user.id, body.newPassword, { mustChangePassword: false })
    } catch (error) {
      if (error.code === 'WEAK_PASSWORD') {
        sendJson(res, 400, { message: error.message })
        return
      }
      throw error
    }
    sessions.revokeUserSessions(req.auth.user.id)
    setCookie(res, serializeExpiredSessionCookie({ secure: Boolean(req.socket?.encrypted) }))
    audit.write({
      userId: req.auth.user.id,
      username: req.auth.user.username,
      action: 'auth.password.change',
      targetType: 'user',
      targetId: req.auth.user.id,
      outcome: 'success',
      requestId: requestId(req)
    })
    sendJson(res, 200, { ok: true })
  })

  function rateLimitRecovery(req, res) {
    if (!recoveryRateLimiter) return true
    let allowed = false
    recoveryRateLimiter(req, res, () => { allowed = true })
    return allowed
  }

  // 已登录用户设置/更新自己的安全问题（首次改密或日常设置时调用）。
  router.post('/api/auth/recovery/challenge', async (req, res) => {
    if (!req.auth?.user) {
      sendJson(res, 401, { message: '请先登录。' })
      return
    }
    const body = await readJsonBody(req)
    try {
      await users.setRecoveryChallenge(req.auth.user.id, {
        question: body.question,
        answer: body.answer
      })
    } catch (error) {
      if (error.code === 'WEAK_RECOVERY_ANSWER' || error.code === 'INVALID_RECOVERY_QUESTION') {
        sendJson(res, 400, { message: error.message })
        return
      }
      throw error
    }
    audit.write({
      userId: req.auth.user.id,
      username: req.auth.user.username,
      action: 'auth.password.recovery.challenge.set',
      targetType: 'user',
      targetId: req.auth.user.id,
      outcome: 'success',
      requestId: requestId(req)
    })
    sendJson(res, 200, { ok: true })
  })

  // 公共免登录：根据用户名返回已设置的安全问题（账号不存在或未设置则统一提示，防枚举）。
  router.post('/api/auth/recovery/question', async (req, res) => {
    if (!rateLimitRecovery(req, res)) return
    let payload
    try {
      payload = await readJsonBody(req)
    } catch (error) {
      sendJson(res, 400, { message: error.message })
      return
    }
    const username = String(payload?.username || '').trim().toLowerCase()
    const challenge = username ? users.getRecoveryQuestion(username) : null
    audit.write({
      userId: challenge?.userId || null,
      username,
      action: 'auth.password.recovery.question',
      targetType: 'user',
      targetId: challenge?.userId || '',
      outcome: 'success',
      requestId: requestId(req)
    })
    if (!challenge) {
      sendJson(res, 404, { message: '该账号未设置安全问题，或账号不存在。请联系本机管理员重置密码。' })
      return
    }
    sendJson(res, 200, { question: challenge.question })
  })

  // 公共免登录：验证安全答案后直接重置密码（强制下次登录再次改密）。
  router.post('/api/auth/recovery/reset', async (req, res) => {
    if (!rateLimitRecovery(req, res)) return
    let body
    try {
      body = await readJsonBody(req)
    } catch (error) {
      sendJson(res, 400, { message: error.message })
      return
    }

    const username = String(body.username || '').trim().toLowerCase()
    const answer = String(body.answer || '')
    const newPassword = String(body.newPassword || '')
    const confirmPassword = String(body.confirmPassword || '')

    if (!username || !answer || !newPassword) {
      sendJson(res, 400, { message: '请完整填写用户名、安全答案和新密码。' })
      return
    }
    if (newPassword !== confirmPassword) {
      sendJson(res, 400, { message: '两次输入的新密码不一致。' })
      return
    }

    const policy = validatePasswordPolicy({ username, password: newPassword })
    if (!policy.ok) {
      sendJson(res, 400, { message: `新密码不符合要求：${policy.reasons.join(',')}` })
      return
    }

    // 单账号失败计数锁定：复用登录失败计数（failed_attempts / locked_until），
    // 防止安全答案（低熵）被爆破。锁定期间拒绝任何重置尝试。
    const candidate = username ? users.findAuthByUsername(username) : null
    if (candidate && candidate.lockedUntil && Date.parse(candidate.lockedUntil) > Date.parse(now())) {
      audit.write({
        userId: candidate.id,
        username,
        action: 'auth.password.recovery.reset',
        targetType: 'user',
        targetId: candidate.id,
        outcome: 'denied',
        requestId: requestId(req),
        details: { reason: 'account-locked' }
      })
      sendJson(res, 423, { message: '账号已临时锁定，请稍后重试或联系本机管理员。', lockedUntil: candidate.lockedUntil })
      return
    }

    const target = await users.verifyRecoveryAnswer(username, answer)
    if (!target) {
      if (candidate) users.recordLoginFailure(candidate.id)
      audit.write({
        userId: candidate ? candidate.id : null,
        username,
        action: 'auth.password.recovery.reset',
        targetType: 'user',
        targetId: candidate ? candidate.id : '',
        outcome: 'failed',
        requestId: requestId(req),
        details: { reason: 'invalid-recovery-answer' }
      })
      sendJson(res, 400, { message: '安全答案不正确，或账号未设置安全问题。' })
      return
    }

    if (!target.isActive) {
      sendJson(res, 403, { message: '该账号已被停用，请联系管理员。' })
      return
    }

    await users.setPassword(target.id, newPassword, { mustChangePassword: true })
    users.recordLoginSuccess(target.id)
    sessions.revokeUserSessions(target.id)
    audit.write({
      userId: target.id,
      username: target.username,
      action: 'auth.password.recovery.reset',
      targetType: 'user',
      targetId: target.id,
      outcome: 'success',
      requestId: requestId(req)
    })
    sendJson(res, 200, { ok: true, message: '密码已重置，请使用新密码登录，并再次修改密码。' })
  })
}

export { INVALID_LOGIN_MESSAGE }
