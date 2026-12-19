import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import { createAuditLogger } from '../auth/audit.js'
import { hasPermission, loadRolePermissions } from '../auth/permissions.js'
import { initializeAuthSchema } from '../auth/schema.js'
import { createUserRepository } from '../auth/userRepository.js'

function createHarness() {
  const db = new DatabaseSync(':memory:')
  initializeAuthSchema(db)
  let clock = Date.parse('2026-07-13T00:00:00.000Z')
  const repository = createUserRepository(db, {
    now: () => new Date(clock).toISOString(),
    randomUUID: () => `user-${db.prepare('SELECT COUNT(*) count FROM users').get().count + 1}`
  })
  return { db, repository, advance: (ms) => { clock += ms } }
}

describe('authentication repositories', () => {
  it('loads the fixed server-side permission matrix', () => {
    const { db } = createHarness()
    expect(loadRolePermissions(db, 'admin')).toHaveLength(19)
    expect(loadRolePermissions(db, 'analyst')).toEqual(expect.arrayContaining(['analysis.run', 'data.import', 'data.edit']))
    expect(loadRolePermissions(db, 'viewer')).toEqual(['monitor.read', 'validation.read', 'workbench.read'])
    expect(hasPermission({ permissions: loadRolePermissions(db, 'admin') }, 'users.manage')).toBe(true)
    expect(hasPermission({ permissions: loadRolePermissions(db, 'viewer') }, 'analysis.run')).toBe(false)
    db.close()
  })

  it('normalizes unique usernames and never exposes password fields from public methods', async () => {
    const { db, repository } = createHarness()
    const created = await repository.createUser({
      username: '  Analyst  ',
      displayName: '事故分析员',
      password: 'Secure-Local-2026!',
      roleId: 'analyst',
      mustChangePassword: false
    })

    expect(created).toMatchObject({ username: 'analyst', displayName: '事故分析员', roleId: 'analyst', isActive: true })
    expect(created).not.toHaveProperty('passwordHash')
    expect(created.permissions).toContain('analysis.run')
    await expect(repository.createUser({
      username: 'ANALYST',
      displayName: '重复账号',
      password: 'Different-Local-2026!',
      roleId: 'viewer'
    })).rejects.toMatchObject({ code: 'USERNAME_CONFLICT' })
    expect(repository.listUsers()).toHaveLength(1)
    expect(repository.findAuthByUsername('ANALYST')).toMatchObject({ username: 'analyst' })
    db.close()
  })

  it('locks after five failures and clears failure state after a successful login', async () => {
    const { db, repository } = createHarness()
    const user = await repository.createUser({
      username: 'reviewer',
      displayName: '复核人员',
      password: 'Secure-Review-2026!',
      roleId: 'reviewer'
    })

    for (let attempt = 0; attempt < 5; attempt += 1) repository.recordLoginFailure(user.id)
    expect(repository.findAuthByUsername('reviewer')).toMatchObject({
      failedAttempts: 5,
      lockedUntil: '2026-07-13T00:10:00.000Z'
    })

    repository.recordLoginSuccess(user.id)
    expect(repository.findAuthByUsername('reviewer')).toMatchObject({ failedAttempts: 0, lockedUntil: null })
    db.close()
  })

  it('redacts secrets recursively from audit details', () => {
    const { db } = createHarness()
    const audit = createAuditLogger(db, { now: () => '2026-07-13T00:00:00.000Z' })
    audit.write({
      username: 'admin',
      action: 'model.config.update',
      outcome: 'success',
      details: {
        safe: 'value',
        apiKey: 'sk-secret',
        nested: { password: 'secret', csrfToken: 'csrf-secret' }
      }
    })

    const row = db.prepare('SELECT detail_json FROM audit_logs').get()
    expect(JSON.parse(row.detail_json)).toEqual({
      safe: 'value',
      apiKey: '[REDACTED]',
      nested: { password: '[REDACTED]', csrfToken: '[REDACTED]' }
    })
    db.close()
  })
})
