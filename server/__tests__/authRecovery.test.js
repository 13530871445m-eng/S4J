import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import { createAuditLogger } from '../auth/audit.js'
import { initializeAuthSchema } from '../auth/schema.js'
import { createSessionService } from '../auth/session.js'
import { createUserRepository } from '../auth/userRepository.js'
import { buildAuthRouter, Router } from '../routes/index.js'
import { createRateLimiter } from '../middleware/rateLimit.js'

function createResponse() {
  return {
    statusCode: null,
    body: null,
    headers: {},
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = value
    },
    end(body) {
      if (body != null) this.body = body
    }
  }
}

function request({ payload = {}, auth = null, cookie = '', csrf = '' } = {}) {
  return {
    payload,
    auth,
    headers: { cookie, 'x-csrf-token': csrf, 'user-agent': 'Vitest Browser' },
    socket: { encrypted: false, remoteAddress: '127.0.0.1' }
  }
}

async function invoke(router, method, pathname, options = {}) {
  const match = router.resolve(method, pathname)
  expect(match).not.toBeNull()
  const req = request(options)
  const res = createResponse()
  await match.handler(req, res, new URL(`http://localhost${pathname}`), match.params)
  return { req, res }
}

async function createHarness(recoveryRateLimiter = createRateLimiter({ windowMs: 60000, max: 5, message: '找回密码请求过于频繁' })) {
  const db = new DatabaseSync(':memory:')
  initializeAuthSchema(db)
  let clock = Date.parse('2026-07-13T00:00:00.000Z')
  let userId = 0
  let sessionId = 0
  let byte = 1
  const now = () => new Date(clock).toISOString()
  const users = createUserRepository(db, { now, randomUUID: () => `user-${++userId}` })
  const sessions = createSessionService(db, {
    now,
    randomUUID: () => `session-${++sessionId}`,
    randomBytes: (size) => Buffer.alloc(size, byte++)
  })
  const audit = createAuditLogger(db, { now })
  const router = buildAuthRouter({
    db,
    users,
    sessions,
    audit,
    now,
    recoveryRateLimiter,
    sendJson: (res, statusCode, body) => { res.statusCode = statusCode; res.body = body },
    readJsonBody: async (req) => req.payload
  })
  return { db, users, sessions, audit, router, advance(ms) { clock += ms } }
}

async function createAdmin(harness, overrides = {}) {
  return harness.users.createUser({
    username: 'localadmin',
    displayName: '本机管理员',
    password: 'Secure-Local-2026!',
    roleId: 'admin',
    mustChangePassword: false,
    ...overrides
  })
}

describe('password recovery via security question', () => {
  it('returns a uniform 404 when the account or challenge does not exist (no enumeration)', async () => {
    const harness = await createHarness()
    const missing = await invoke(harness.router, 'POST', '/api/auth/recovery/question', {
      payload: { username: 'ghost' }
    })
    expect(missing.res.statusCode).toBe(404)
    expect(JSON.stringify(missing.res.body)).not.toMatch(/ghost/i)

    const admin = await createAdmin(harness)
    const noChallenge = await invoke(harness.router, 'POST', '/api/auth/recovery/question', {
      payload: { username: 'localadmin' }
    })
    expect(noChallenge.res.statusCode).toBe(404)
    expect(noChallenge.res.body.message).toEqual(admin && expect.any(String))
    harness.db.close()
  })

  it('verifies the answer, resets the password, and forces a change on next login', async () => {
    const harness = await createHarness()
    const admin = await createAdmin(harness)
    await harness.users.setRecoveryChallenge(admin.id, { question: '宠物的名字？', answer: 'Mimi' })

    const question = await invoke(harness.router, 'POST', '/api/auth/recovery/question', {
      payload: { username: 'localadmin' }
    })
    expect(question.res).toMatchObject({ statusCode: 200, body: { question: '宠物的名字？' } })

    const wrong = await invoke(harness.router, 'POST', '/api/auth/recovery/reset', {
      payload: { username: 'localadmin', answer: 'wrong', newPassword: 'Recovered-Local-2026!', confirmPassword: 'Recovered-Local-2026!' }
    })
    expect(wrong.res.statusCode).toBe(400)

    const reset = await invoke(harness.router, 'POST', '/api/auth/recovery/reset', {
      payload: { username: 'localadmin', answer: 'Mimi', newPassword: 'Recovered-Local-2026!', confirmPassword: 'Recovered-Local-2026!' }
    })
    expect(reset.res.statusCode).toBe(200)
    expect(harness.users.findAuthByUsername('localadmin').mustChangePassword).toBe(true)
    // 新密码可登录，且旧密码失效
    expect((await invoke(harness.router, 'POST', '/api/auth/login', { payload: { username: 'localadmin', password: 'Secure-Local-2026!' } })).res.statusCode).toBe(401)
    expect((await invoke(harness.router, 'POST', '/api/auth/login', { payload: { username: 'localadmin', password: 'Recovered-Local-2026!' } })).res.statusCode).toBe(200)
    expect(harness.db.prepare("SELECT COUNT(*) count FROM audit_logs WHERE action='auth.password.recovery.reset' AND outcome='success'").get().count).toBe(1)
    harness.db.close()
  })

  it('rejects weak new passwords and mismatched confirmation', async () => {
    const weakHarness = await createHarness()
    const weakAdmin = await createAdmin(weakHarness)
    await weakHarness.users.setRecoveryChallenge(weakAdmin.id, { question: '宠物的名字？', answer: 'Mimi' })
    const weak = await invoke(weakHarness.router, 'POST', '/api/auth/recovery/reset', {
      payload: { username: 'localadmin', answer: 'Mimi', newPassword: 'short', confirmPassword: 'short' }
    })
    expect(weak.res.statusCode).toBe(400)
    weakHarness.db.close()

    const mismatchHarness = await createHarness()
    const mismatchAdmin = await createAdmin(mismatchHarness)
    await mismatchHarness.users.setRecoveryChallenge(mismatchAdmin.id, { question: '宠物的名字？', answer: 'Mimi' })
    const mismatch = await invoke(mismatchHarness.router, 'POST', '/api/auth/recovery/reset', {
      payload: { username: 'localadmin', answer: 'Mimi', newPassword: 'Recovered-Local-2026!', confirmPassword: 'Different-Local-2026!' }
    })
    expect(mismatch.res.statusCode).toBe(400)
    mismatchHarness.db.close()
  })

  it('lets an authenticated user set their own recovery challenge', async () => {
    const harness = await createHarness()
    const admin = await createAdmin(harness)
    const loggedIn = await invoke(harness.router, 'POST', '/api/auth/login', { payload: { username: 'localadmin', password: 'Secure-Local-2026!' } })
    const auth = harness.sessions.authenticate(request({ cookie: String(loggedIn.res.headers['set-cookie'] || '').split(';')[0] }))

    const set = await invoke(harness.router, 'POST', '/api/auth/recovery/challenge', {
      auth,
      payload: { question: '宠物的名字？', answer: 'Mimi' }
    })
    expect(set.res).toMatchObject({ statusCode: 200, body: { ok: true } })
    expect(harness.users.hasRecoveryChallenge('localadmin')).toBe(true)

    const unauthorized = await invoke(harness.router, 'POST', '/api/auth/recovery/challenge', {
      payload: { question: 'x', answer: 'y' }
    })
    expect(unauthorized.res.statusCode).toBe(401)
    harness.db.close()
  })

  it('rate limits public recovery endpoints', async () => {
    const harness = await createHarness()
    for (let i = 0; i < 5; i += 1) {
      await invoke(harness.router, 'POST', '/api/auth/recovery/question', { payload: { username: 'ghost' } })
    }
    const blocked = await invoke(harness.router, 'POST', '/api/auth/recovery/question', { payload: { username: 'ghost' } })
    expect(blocked.res.statusCode).toBe(429)
    harness.db.close()
  })

  it('locks the account after repeated wrong recovery answers and rejects until the lock expires', async () => {
    // 用宽松限流器隔离"全局限流 vs 单账号锁定"，避免 60s/5 的全局窗口干扰断言。
    const harness = await createHarness(createRateLimiter({ windowMs: 60000, max: 200, message: '找回密码请求过于频繁' }))
    const admin = await createAdmin(harness)
    await harness.users.setRecoveryChallenge(admin.id, { question: '宠物的名字？', answer: 'Mimi' })

    // 连续 5 次错误答案：第 5 次触发锁定（仍返回 400，因为答案确实错）
    for (let i = 0; i < 5; i += 1) {
      const wrong = await invoke(harness.router, 'POST', '/api/auth/recovery/reset', {
        payload: { username: 'localadmin', answer: 'wrong', newPassword: 'Recovered-Local-2026!', confirmPassword: 'Recovered-Local-2026!' }
      })
      expect(wrong.res.statusCode).toBe(400)
    }

    // 锁定后应拒绝：即使答案正确也返回 423
    const lockedCorrect = await invoke(harness.router, 'POST', '/api/auth/recovery/reset', {
      payload: { username: 'localadmin', answer: 'Mimi', newPassword: 'Recovered-Local-2026!', confirmPassword: 'Recovered-Local-2026!' }
    })
    expect(lockedCorrect.res.statusCode).toBe(423)

    // 锁定期间错误答案同样返回 423
    const lockedWrong = await invoke(harness.router, 'POST', '/api/auth/recovery/reset', {
      payload: { username: 'localadmin', answer: 'wrong', newPassword: 'Recovered-Local-2026!', confirmPassword: 'Recovered-Local-2026!' }
    })
    expect(lockedWrong.res.statusCode).toBe(423)

    // 落库确认：failed_attempts=5、locked_until 已设置
    const row = harness.db.prepare('SELECT failed_attempts, locked_until FROM users WHERE username = ?').get('localadmin')
    expect(Number(row.failed_attempts)).toBe(5)
    expect(row.locked_until).not.toBeNull()

    // 审计：5 次失败 + 2 次锁定拒绝
    expect(harness.db.prepare("SELECT COUNT(*) count FROM audit_logs WHERE action='auth.password.recovery.reset' AND outcome='failed'").get().count).toBe(5)
    expect(harness.db.prepare("SELECT COUNT(*) count FROM audit_logs WHERE action='auth.password.recovery.reset' AND outcome='denied'").get().count).toBe(2)

    // 锁定期满（推进 11 分钟）后，正确答案可重置
    harness.advance(11 * 60 * 1000)
    const reset = await invoke(harness.router, 'POST', '/api/auth/recovery/reset', {
      payload: { username: 'localadmin', answer: 'Mimi', newPassword: 'Recovered-Local-2026!', confirmPassword: 'Recovered-Local-2026!' }
    })
    expect(reset.res.statusCode).toBe(200)
    harness.db.close()
  })
})
