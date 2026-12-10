import { randomUUID as nodeRandomUUID } from 'node:crypto'

import { hashPassword, validatePasswordPolicy, verifyPassword } from './password.js'
import { loadRolePermissions } from './permissions.js'

const RECOVERY_ANSWER_MIN_LENGTH = 4

function normalizeRecoveryAnswer(value) {
  return String(value || '').trim().toLowerCase()
}

function authError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function normalizeUsername(value) {
  return String(value || '').trim().toLowerCase()
}

function booleanValue(value) {
  return Number(value) === 1
}

function authRecord(row) {
  if (!row) return null
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    roleId: row.role_id,
    isActive: booleanValue(row.is_active),
    failedAttempts: Number(row.failed_attempts) || 0,
    lockedUntil: row.locked_until || null,
    mustChangePassword: booleanValue(row.must_change_password),
    passwordChangedAt: row.password_changed_at || null,
    lastLoginAt: row.last_login_at || null,
    passwordHash: row.password_hash,
    passwordSalt: row.password_salt,
    passwordParams: row.password_params
  }
}

export function createUserRepository(db, dependencies = {}) {
  const now = dependencies.now || (() => new Date().toISOString())
  const randomUUID = dependencies.randomUUID || nodeRandomUUID

  function publicUser(row) {
    if (!row) return null
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      roleId: row.role_id,
      isActive: booleanValue(row.is_active),
      failedAttempts: Number(row.failed_attempts) || 0,
      lockedUntil: row.locked_until || null,
      mustChangePassword: booleanValue(row.must_change_password),
      passwordChangedAt: row.password_changed_at || null,
      lastLoginAt: row.last_login_at || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      permissions: loadRolePermissions(db, row.role_id)
    }
  }

  function findRowByUsername(username) {
    return db.prepare('SELECT * FROM users WHERE username = ?').get(normalizeUsername(username)) || null
  }

  function findRowById(id) {
    return db.prepare('SELECT * FROM users WHERE id = ?').get(String(id || '')) || null
  }

  return Object.freeze({
    async createUser(input = {}) {
      const username = normalizeUsername(input.username)
      const displayName = String(input.displayName || username).trim()
      const roleId = String(input.roleId || 'viewer')
      if (!/^[a-z0-9._-]{3,64}$/.test(username)) throw authError('INVALID_USERNAME', '用户名格式无效。')
      if (!db.prepare('SELECT id FROM roles WHERE id = ?').get(roleId)) throw authError('INVALID_ROLE', '角色不存在。')
      const policy = validatePasswordPolicy({ username, password: input.password })
      if (!policy.ok) throw authError('WEAK_PASSWORD', `密码不符合要求：${policy.reasons.join(',')}`)
      const password = await hashPassword(input.password)
      const timestamp = now()
      const id = randomUUID()
      try {
        db.prepare(`
          INSERT INTO users (
            id, username, display_name, password_hash, password_salt, password_params,
            role_id, is_active, failed_attempts, locked_until, must_change_password,
            password_changed_at, last_login_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, NULL, ?, ?)
        `).run(
          id,
          username,
          displayName,
          password.hash,
          password.salt,
          JSON.stringify(password.params),
          roleId,
          input.isActive === false ? 0 : 1,
          input.mustChangePassword === false ? 0 : 1,
          input.mustChangePassword === false ? timestamp : null,
          timestamp,
          timestamp
        )
      } catch (error) {
        if (String(error.message).includes('UNIQUE constraint failed: users.username')) {
          throw authError('USERNAME_CONFLICT', '用户名已存在。')
        }
        throw error
      }
      return publicUser(findRowById(id))
    },

    findAuthByUsername(username) {
      return authRecord(findRowByUsername(username))
    },

    findById(id) {
      return publicUser(findRowById(id))
    },

    listUsers() {
      return db.prepare('SELECT * FROM users ORDER BY username').all().map(publicUser)
    },

    updateUser(id, changes = {}) {
      const current = findRowById(id)
      if (!current) throw authError('USER_NOT_FOUND', '用户不存在。')
      const roleId = changes.roleId == null ? current.role_id : String(changes.roleId)
      if (!db.prepare('SELECT id FROM roles WHERE id = ?').get(roleId)) throw authError('INVALID_ROLE', '角色不存在。')
      const displayName = changes.displayName == null ? current.display_name : String(changes.displayName).trim()
      const isActive = changes.isActive == null ? current.is_active : changes.isActive ? 1 : 0
      db.prepare('UPDATE users SET display_name = ?, role_id = ?, is_active = ?, updated_at = ? WHERE id = ?')
        .run(displayName, roleId, isActive, now(), current.id)
      return publicUser(findRowById(current.id))
    },

    async setPassword(id, password, { mustChangePassword = false } = {}) {
      const current = findRowById(id)
      if (!current) throw authError('USER_NOT_FOUND', '用户不存在。')
      const policy = validatePasswordPolicy({ username: current.username, password })
      if (!policy.ok) throw authError('WEAK_PASSWORD', `密码不符合要求：${policy.reasons.join(',')}`)
      const nextPassword = await hashPassword(password)
      const timestamp = now()
      db.prepare(`
        UPDATE users
        SET password_hash = ?, password_salt = ?, password_params = ?,
            must_change_password = ?, password_changed_at = ?, failed_attempts = 0,
            locked_until = NULL, updated_at = ?
        WHERE id = ?
      `).run(
        nextPassword.hash,
        nextPassword.salt,
        JSON.stringify(nextPassword.params),
        mustChangePassword ? 1 : 0,
        mustChangePassword ? null : timestamp,
        timestamp,
        current.id
      )
      return publicUser(findRowById(current.id))
    },

    recordLoginFailure(id) {
      const current = findRowById(id)
      if (!current) return null
      const attempts = Number(current.failed_attempts) + 1
      const lockedUntil = attempts >= 5 ? new Date(Date.parse(now()) + 10 * 60 * 1000).toISOString() : null
      db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?')
        .run(attempts, lockedUntil, now(), current.id)
      return authRecord(findRowById(current.id))
    },

    recordLoginSuccess(id) {
      const timestamp = now()
      db.prepare(`
        UPDATE users
        SET failed_attempts = 0, locked_until = NULL, last_login_at = ?, updated_at = ?
        WHERE id = ?
      `).run(timestamp, timestamp, String(id))
      return authRecord(findRowById(id))
    },

    hasRecoveryChallenge(username) {
      const row = findRowByUsername(username)
      return Boolean(row && row.recovery_question && row.recovery_answer_hash && row.recovery_answer_salt)
    },

    async setRecoveryChallenge(id, { question, answer } = {}) {
      const current = findRowById(id)
      if (!current) throw authError('USER_NOT_FOUND', '用户不存在。')
      const normalizedQuestion = String(question || '').trim()
      const normalizedAnswer = normalizeRecoveryAnswer(answer)
      if (normalizedQuestion.length < 2) throw authError('INVALID_RECOVERY_QUESTION', '安全问题不能为空。')
      if (normalizedAnswer.length < RECOVERY_ANSWER_MIN_LENGTH) {
        throw authError('WEAK_RECOVERY_ANSWER', '安全答案至少需要 4 个字符。')
      }
      const stored = await hashPassword(normalizedAnswer)
      db.prepare(`
        UPDATE users
        SET recovery_question = ?, recovery_answer_hash = ?, recovery_answer_salt = ?,
            recovery_answer_params = ?, updated_at = ?
        WHERE id = ?
      `).run(
        normalizedQuestion,
        stored.hash,
        stored.salt,
        JSON.stringify(stored.params),
        now(),
        current.id
      )
      return publicUser(findRowById(current.id))
    },

    getRecoveryQuestion(username) {
      const row = findRowByUsername(username)
      if (!row || !row.recovery_question || !row.recovery_answer_hash || !row.recovery_answer_salt) return null
      return { userId: row.id, question: row.recovery_question }
    },

    async verifyRecoveryAnswer(username, answer) {
      const row = findRowByUsername(username)
      if (!row || !row.recovery_answer_hash || !row.recovery_answer_salt) return null
      const verified = await verifyPassword(normalizeRecoveryAnswer(answer), {
        hash: row.recovery_answer_hash,
        salt: row.recovery_answer_salt,
        params: row.recovery_answer_params
      })
      if (!verified) return null
      return publicUser(row)
    }
  })
}

export { authError, normalizeUsername }
