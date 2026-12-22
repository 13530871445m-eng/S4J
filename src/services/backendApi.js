import { apiJson } from './apiClient.js'

const request = (path, options = {}) => apiJson(path, options)

export async function fetchBackendBootstrap() {
  return request('/bootstrap')
}

export async function fetchBackendHealth() {
  return request('/health')
}

export async function importAccidents(items, sourceName = 'manual-import') {
  return request('/accidents/import', {
    method: 'POST',
    body: JSON.stringify({ items, sourceName })
  })
}

export async function fetchAccidentDetail(id) {
  return request(`/accidents/${encodeURIComponent(id)}`)
}

export async function updateAccident(id, patch) {
  return request(`/accidents/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch)
  })
}

export async function deleteAccident(id) {
  return request(`/accidents/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  })
}

export async function fetchGoldCases() {
  return request('/gold-cases')
}

export async function fetchGoldCase(id) {
  return request(`/gold-cases/${encodeURIComponent(id)}`)
}

export async function applyGoldCaseLabels(id, payload) {
  return request(`/gold-cases/${encodeURIComponent(id)}/apply`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function fetchSourceBackedDrafts() {
  return request('/source-backed-drafts')
}

export async function applySourceBackedLabels(id, payload) {
  return request(`/source-backed-drafts/${encodeURIComponent(id)}/apply`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function fetchCurationQueue(query = {}) {
  const params = new URLSearchParams()
  if (query.reason) params.set('reason', query.reason)
  const suffix = params.toString() ? `?${params.toString()}` : ''
  return request(`/accidents/curation-queue${suffix}`)
}

export async function fetchAccidentSnapshotStatus() {
  return request('/accidents/snapshot-status')
}

export async function exportAccidentSnapshot(confirm) {
  return request('/accidents/export-snapshot', {
    method: 'POST',
    body: JSON.stringify({ confirm })
  })
}

export async function saveAccidentMeasure(id, payload) {
  return request(`/accidents/${encodeURIComponent(id)}/measures`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function updateAccidentMeasure(id, measureId, payload) {
  return request(`/accidents/${encodeURIComponent(id)}/measures/${encodeURIComponent(measureId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload)
  })
}

export async function saveAccidentSession(id, payload) {
  return request(`/accidents/${encodeURIComponent(id)}/sessions`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function saveAccidentFiveWhy(id, steps) {
  return request(`/accidents/${encodeURIComponent(id)}/five-why`, {
    method: 'PUT',
    body: JSON.stringify({ steps })
  })
}

export async function downloadInvestigationReport(id, format = 'docx') {
  const { apiBlob } = await import('./apiClient.js')
  return apiBlob(`/accidents/${encodeURIComponent(id)}/investigation-report`, {
    method: 'POST',
    body: JSON.stringify({ format })
  })
}

export async function parseAccidentReport(payload) {
  return request('/reports/parse', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function fetchRiskPoints() {
  return request('/risk-points')
}

export async function createRiskPoint(item) {
  return request('/risk-points', {
    method: 'POST',
    body: JSON.stringify(item)
  })
}

export async function updateRiskPoint(id, item) {
  return request(`/risk-points/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(item)
  })
}

export async function deleteRiskPoint(id) {
  return request(`/risk-points/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  })
}

export async function clearWorkspaceData() {
  return request('/workspace', {
    method: 'DELETE'
  })
}

export async function fetchGnnExport() {
  return request('/gnn/export')
}

export async function inferByBn(payload) {
  return request('/bn/infer', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function interveneByBn(payload) {
  return request('/bn/intervene', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function refreshSensorEvidence(payload) {
  return request('/sensor/refresh', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function fetchSimilarAccimapCases(payload) {
  return request('/gnn/similar', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function fetchValidationSummary() {
  return request('/validation/summary')
}

export async function fetchGnnDependencies() {
  return request('/gnn/dependencies')
}

export async function startGnnTraining(payload = {}) {
  return request('/gnn/train', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function fetchGnnRuns() {
  return request('/gnn/runs')
}

export async function fetchGnnRun(runId) {
  return request(`/gnn/train/${encodeURIComponent(runId)}`)
}

export async function fetchLecConfig() {
  return request('/lec/config')
}

export async function updateLecConfig(config) {
  return request('/lec/config', {
    method: 'PUT',
    body: JSON.stringify(config)
  })
}

export async function traceByAi(payload) {
  return request('/ai/trace', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function predictByAi(payload) {
  return request('/ai/predict', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function generateSolutionByAi(payload) {
  return request('/ai/solution', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function fetchAiConfig() {
  return request('/ai/config')
}

export async function reverseTrace(payload) {
  return request('/trace/reverse', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function forwardPredict(payload) {
  return request('/predict/forward', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function updateAiConfig(payload) {
  return request('/ai/config', {
    method: 'PUT',
    body: JSON.stringify(payload)
  })
}

export async function fetchProviderProfiles() {
  return request('/ai/providers')
}

export async function createProviderProfile(payload) {
  return request('/ai/providers', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function updateProviderProfile(id, payload) {
  return request(`/ai/providers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  })
}

export async function deleteProviderProfile(id) {
  return request(`/ai/providers/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  })
}

export async function testProviderProfile(id) {
  return request(`/ai/providers/${encodeURIComponent(id)}/test`, {
    method: 'POST'
  })
}

export async function fetchTraceFull(id, options = {}) {
  const params = new URLSearchParams()
  const fields = Array.isArray(options?.fields) ? options.fields.filter(Boolean) : []
  if (fields.length > 0) {
    params.set('fields', fields.join(','))
  }
  const qs = params.toString()
  return request(`/trace/full/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`)
}

export async function clearTraceCache() {
  return request('/trace/cache/clear', {
    method: 'POST'
  })
}

export async function fetchCounterfactual(payload) {
  return request('/causal/counterfactual', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function fetchTrendForecast(payload) {
  return request('/trend/forecast', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}

export async function fetchSemanticSimilarity(payload) {
  return request('/semantic/similarity', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}
