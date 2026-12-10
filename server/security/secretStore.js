import { createHash, randomBytes, createCipheriv, createDecipheriv, randomUUID } from 'node:crypto'
import { AgentError, AGENT_ERROR_CODES } from '../services/agent/errors.js'

const ENV_PREFIX = 'env:'
const DB_PREFIX = 'encrypted-db:'

export function createSecretStore({ db, masterKey, env, now = () => new Date().toISOString() } = {}) {
  if (!db || typeof db.exec !== 'function') throw new TypeError('A SQLite database is required')
  const envSource = env || {}

  db.exec(`
    CREATE TABLE IF NOT EXISTS agent_secrets (
      id          TEXT PRIMARY KEY,
      iv          TEXT NOT NULL,
      auth_tag    TEXT NOT NULL,
      ciphertext  TEXT NOT NULL,
      created_at  TEXT NOT NULL
    );
  `)

  const key = masterKey ? createHash('sha256').update(masterKey).digest() : null

  function requireKey() {
    if (!key) throw new AgentError(AGENT_ERROR_CODES.SECRET_STORE_UNAVAILABLE, '未配置 S4J_MASTER_KEY，无法持久化或解密密钥。', { statusCode: 500 })
    return key
  }

  function store(secret) {
    const derivedKey = requireKey()
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', derivedKey, iv)
    const ciphertext = Buffer.concat([cipher.update(String(secret), 'utf8'), cipher.final()])
    const authTag = cipher.getAuthTag()
    const id = randomUUID()
    db.prepare('INSERT INTO agent_secrets (id, iv, auth_tag, ciphertext, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, iv.toString('base64'), authTag.toString('base64'), ciphertext.toString('base64'), now())
    return `${DB_PREFIX}${id}`
  }

  function resolve(ref) {
    if (typeof ref !== 'string' || ref.length === 0) {
      throw new AgentError(AGENT_ERROR_CODES.SECRET_STORE_UNAVAILABLE, '密钥引用为空。', { statusCode: 400 })
    }
    if (ref.startsWith(ENV_PREFIX)) {
      const name = ref.slice(ENV_PREFIX.length)
      const value = envSource[name]
      if (typeof value !== 'string' || value.length === 0) {
        throw new AgentError(AGENT_ERROR_CODES.SECRET_STORE_UNAVAILABLE, `环境变量 ${name} 未配置。`, { statusCode: 500 })
      }
      return value
    }
    if (ref.startsWith(DB_PREFIX)) {
      const derivedKey = requireKey()
      const id = ref.slice(DB_PREFIX.length)
      const row = db.prepare('SELECT iv, auth_tag, ciphertext FROM agent_secrets WHERE id = ?').get(id)
      if (!row) throw new AgentError(AGENT_ERROR_CODES.SECRET_STORE_UNAVAILABLE, '密钥记录不存在。', { statusCode: 404 })
      const decipher = createDecipheriv('aes-256-gcm', derivedKey, Buffer.from(row.iv, 'base64'))
      decipher.setAuthTag(Buffer.from(row.auth_tag, 'base64'))
      return Buffer.concat([decipher.update(Buffer.from(row.ciphertext, 'base64')), decipher.final()]).toString('utf8')
    }
    throw new AgentError(AGENT_ERROR_CODES.SECRET_STORE_UNAVAILABLE, `未知的密钥引用方案：${ref.split(':')[0]}`, { statusCode: 400 })
  }

  return { store, resolve }
}
