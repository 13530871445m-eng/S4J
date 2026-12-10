import { apiJson } from './apiClient.js'

const encodeId = (value) => encodeURIComponent(String(value || ''))
const postJson = (path, payload = {}) => apiJson(path, {
  method: 'POST',
  body: JSON.stringify(payload)
})

export function listValidationProjects() {
  return apiJson('/validation/projects')
}

export function createValidationProject(payload) {
  return postJson('/validation/projects', payload)
}

export function listValidationReviewCases(projectId) {
  return apiJson(`/validation/projects/${encodeId(projectId)}/cases`)
}

export function getValidationReviewPacket(projectId, caseId) {
  return apiJson(`/validation/projects/${encodeId(projectId)}/cases/${encodeId(caseId)}`)
}

export function saveValidationReviewDecision(projectId, payload) {
  return postJson(`/validation/projects/${encodeId(projectId)}/reviews`, payload)
}

export function freezeValidationProject(projectId, payload = {}) {
  return postJson(`/validation/projects/${encodeId(projectId)}/freeze`, payload)
}

export function runValidationProject(projectId, payload = {}) {
  return postJson(`/validation/projects/${encodeId(projectId)}/run`, payload)
}

export function getValidationReport(reportId) {
  return apiJson(`/validation/reports/${encodeId(reportId)}`)
}

export function releaseValidationReport(reportId, payload = {}) {
  return postJson(`/validation/reports/${encodeId(reportId)}/release`, payload)
}
