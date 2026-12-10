import { promisify } from 'node:util'
import { randomBytes, scrypt as nodeScrypt, timingSafeEqual } from 'node:crypto'

const scrypt = promisify(nodeScrypt)

export const DEFAULT_SCRYPT_PARAMS = Object.freeze({
  version: 1,
  N: 32768,
  r: 8,
  p: 1,
  keylen: 64
})

const COMMON_PASSWORDS = new Set([
  '1234567890',
  'password123',
  'qwerty12345',
  'admin123456',
  '1111111111',
  '0000000000'
])

function normalizeParams(value) {
  const source = typeof value === 'string' ? JSON.parse(value) : value
  const params = { ...DEFAULT_SCRYPT_PARAMS, ...(source || {}) }
  for (const key of ['N', 'r', 'p', 'keylen']) {
    if (!Number.isInteger(Number(params[key])) || Number(params[key]) <= 0) throw new Error(`Invalid scrypt parameter: ${key}`)
    params[key] = Number(params[key])
  }
  params.version = Number(params.version) || 1
  return params
}

async function derive(password, salt, params) {
  return scrypt(String(password), salt, params.keylen, {
    N: params.N,
    r: params.r,
    p: params.p,
    maxmem: 64 * 1024 * 1024
  })
}

export function validatePasswordPolicy({ username = '', password = '' } = {}) {
  const reasons = []
  const plain = String(password)
  const normalized = plain.trim().toLowerCase()
  const normalizedUsername = String(username).trim().toLowerCase()

  if (plain.length < 10) reasons.push('password-too-short')
  if (COMMON_PASSWORDS.has(normalized)) reasons.push('common-password')
  if (normalizedUsername.length >= 3 && normalized.includes(normalizedUsername)) reasons.push('contains-username')
  if (!/[A-Za-z]/.test(plain) || !/[^A-Za-z]/.test(plain)) reasons.push('insufficient-character-variety')

  return { ok: reasons.length === 0, reasons }
}

export async function hashPassword(password, options = {}) {
  const params = normalizeParams(options.params || DEFAULT_SCRYPT_PARAMS)
  const salt = options.salt ? Buffer.from(options.salt, 'base64') : randomBytes(16)
  if (salt.length < 16) throw new Error('Password salt must be at least 16 bytes')
  const hash = await derive(password, salt, params)
  return {
    hash: hash.toString('base64'),
    salt: salt.toString('base64'),
    params: Object.freeze({ ...params })
  }
}

export async function verifyPassword(password, record = {}) {
  try {
    const params = normalizeParams(record.params)
    const salt = Buffer.from(String(record.salt || ''), 'base64')
    const expected = Buffer.from(String(record.hash || ''), 'base64')
    if (salt.length < 16 || expected.length !== params.keylen) return false
    const actual = await derive(password, salt, params)
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}
