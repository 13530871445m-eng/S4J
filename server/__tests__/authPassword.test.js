import { describe, expect, it } from 'vitest'

import {
  DEFAULT_SCRYPT_PARAMS,
  hashPassword,
  validatePasswordPolicy,
  verifyPassword
} from '../auth/password.js'

describe('authentication passwords', () => {
  it('uses distinct salts and verifies only the correct password', async () => {
    const first = await hashPassword('SafePassword-2026')
    const second = await hashPassword('SafePassword-2026')

    expect(first.salt).not.toBe(second.salt)
    expect(first.hash).not.toBe(second.hash)
    expect(first.params).toEqual(DEFAULT_SCRYPT_PARAMS)
    expect(Buffer.from(first.salt, 'base64')).toHaveLength(16)
    expect(Buffer.from(first.hash, 'base64')).toHaveLength(64)
    expect(await verifyPassword('SafePassword-2026', first)).toBe(true)
    expect(await verifyPassword('wrong-password', first)).toBe(false)
  })

  it('rejects short, username-derived, and common passwords', () => {
    expect(validatePasswordPolicy({ username: 'admin', password: 'short' })).toMatchObject({ ok: false })
    expect(validatePasswordPolicy({ username: 'admin', password: 'admin123456' })).toMatchObject({ ok: false })
    expect(validatePasswordPolicy({ username: 'safe', password: '1234567890' })).toMatchObject({ ok: false })
    expect(validatePasswordPolicy({ username: 'safe', password: 'A-long-local-password' })).toEqual({ ok: true, reasons: [] })
  })

  it('returns false for malformed stored password records', async () => {
    await expect(verifyPassword('anything', { hash: '', salt: '', params: {} })).resolves.toBe(false)
  })
})
