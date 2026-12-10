import { apiJson } from '@/services/apiClient.js'
const prefix = '/domains/special-gas/validation'
export const listValidationCases = (projectId) => apiJson(`${prefix}/projects/${encodeURIComponent(projectId)}/cases`)
export const getValidationCase = (projectId, caseId) => apiJson(`${prefix}/projects/${encodeURIComponent(projectId)}/cases/${encodeURIComponent(caseId)}`)
export const submitValidationReview = (projectId, payload) => apiJson(`${prefix}/projects/${encodeURIComponent(projectId)}/reviews`, { method: 'POST', body: JSON.stringify(payload) })
export const freezeValidationProject = (projectId) => apiJson(`${prefix}/projects/${encodeURIComponent(projectId)}/freeze`, { method: 'POST', body: '{}' })
export const startValidationRun = (projectId) => apiJson(`${prefix}/projects/${encodeURIComponent(projectId)}/runs`, { method: 'POST', body: '{}' })
export const getValidationRun = (runId) => apiJson(`${prefix}/runs/${encodeURIComponent(runId)}`)
export const getLatestValidationReport = (projectId) => apiJson(`${prefix}/projects/${encodeURIComponent(projectId)}/reports/latest`)
