import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import { AUTH_SCHEMA_VERSION, initializeAuthSchema } from '../auth/schema.js'

function tableNames(db) {
  return db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((row) => row.name)
}

describe('authentication schema', () => {
  it('creates the versioned authentication tables and fixed role permissions idempotently', () => {
    const db = new DatabaseSync(':memory:')
    const now = () => '2026-07-13T00:00:00.000Z'

    const first = initializeAuthSchema(db, { now })
    const second = initializeAuthSchema(db, { now })

    expect(AUTH_SCHEMA_VERSION).toBe(1)
    expect(first.appliedVersions).toEqual([1])
    expect(second.appliedVersions).toEqual([])
    expect(tableNames(db)).toEqual(expect.arrayContaining([
      'audit_logs',
      'permissions',
      'role_permissions',
      'roles',
      'schema_migrations',
      'sessions',
      'users'
    ]))
    expect(db.prepare('SELECT id FROM roles ORDER BY id').all().map((row) => row.id))
      .toEqual(['admin', 'analyst', 'reviewer', 'viewer'])
    expect(db.prepare('SELECT permission_key FROM permissions ORDER BY permission_key').all()).toHaveLength(19)
    expect(db.prepare('SELECT COUNT(*) count FROM role_permissions WHERE role_id = ?').get('admin').count).toBe(19)
    expect(db.prepare('SELECT COUNT(*) count FROM role_permissions WHERE role_id = ?').get('analyst').count).toBe(11)
    expect(db.prepare('SELECT COUNT(*) count FROM role_permissions WHERE role_id = ?').get('reviewer').count).toBe(8)
    expect(db.prepare('SELECT COUNT(*) count FROM role_permissions WHERE role_id = ?').get('viewer').count).toBe(3)
    expect(db.prepare('SELECT version, name, applied_at FROM schema_migrations').all()).toEqual([
      { version: 1, name: 'local-auth-rbac', applied_at: '2026-07-13T00:00:00.000Z' }
    ])
    expect(db.prepare('PRAGMA foreign_keys').get().foreign_keys).toBe(1)
    db.close()
  })
})
