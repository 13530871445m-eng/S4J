import { apiJson } from './apiClient.js'

export function login({ username, password } = {}) {
  return apiJson('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: String(username || ''), password: String(password || '') })
  })
}

export function getCurrentSession() {
  return apiJson('/auth/me')
}

export function logout() {
  return apiJson('/auth/logout', { method: 'POST' })
}

export function getRecoveryQuestion(username) {
  return apiJson('/auth/recovery/question', {
    method: 'POST',
    body: JSON.stringify({ username: String(username || '').trim() })
  })
}

export function resetPasswordWithAnswer({ username, answer, newPassword, confirmPassword } = {}) {
  return apiJson('/auth/recovery/reset', {
    method: 'POST',
    body: JSON.stringify({
      username: String(username || '').trim(),
      answer: String(answer || ''),
      newPassword: String(newPassword || ''),
      confirmPassword: String(confirmPassword || '')
    })
  })
}

export function setRecoveryChallenge({ question, answer } = {}) {
  return apiJson('/auth/recovery/challenge', {
    method: 'POST',
    body: JSON.stringify({ question, answer })
  })
}

export function changePassword({ currentPassword, newPassword } = {}) {
  return apiJson('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword })
  })
}

export function listUsers() {
  return apiJson('/users')
}

export function createUser(payload) {
  return apiJson('/users', { method: 'POST', body: JSON.stringify(payload) })
}

export function updateUser(userId, payload) {
  return apiJson(`/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

export function resetPassword(userId) {
  return apiJson(`/users/${encodeURIComponent(userId)}/reset-password`, { method: 'POST' })
}

export function revokeSessions(userId) {
  return apiJson(`/users/${encodeURIComponent(userId)}/revoke-sessions`, { method: 'POST' })
}

export function listAuditLogs(query = {}) {
  const search = new URLSearchParams()
  if (query.offset != null) search.set('offset', String(query.offset))
  if (query.limit != null) search.set('limit', String(query.limit))
  const suffix = search.toString()
  return apiJson(`/audit-logs${suffix ? `?${suffix}` : ''}`)
}
