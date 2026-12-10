import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { initializeAuthSchema, ROLE_PERMISSION_KEYS } from '../auth/schema.js'
import { resolveAccessPolicy } from '../auth/accessPolicy.js'

describe('agent foundation permissions', () => {
  it('grants agent.use to operational roles but not viewer', () => {
    expect(ROLE_PERMISSION_KEYS.admin).toContain('agent.use')
    expect(ROLE_PERMISSION_KEYS.analyst).toContain('agent.use')
    expect(ROLE_PERMISSION_KEYS.reviewer).toContain('agent.use')
    expect(ROLE_PERMISSION_KEYS.viewer).not.toContain('agent.use')
    const db = new DatabaseSync(':memory:'); initializeAuthSchema(db)
    expect(db.prepare("SELECT permission_key FROM permissions WHERE permission_key='agent.use'").get()).toEqual({ permission_key: 'agent.use' })
    db.close()
  })

  it('protects Agent and provider profile routes explicitly', () => {
    expect(resolveAccessPolicy('GET', '/api/agent/sessions')).toEqual({ public: false, permission: 'agent.use', csrf: false })
    expect(resolveAccessPolicy('POST', '/api/agent/sessions')).toEqual({ public: false, permission: 'agent.use', csrf: true })
    expect(resolveAccessPolicy('POST', '/api/ai/providers/p1/test')).toEqual({ public: false, permission: 'model.manage', csrf: true })
  })
})
