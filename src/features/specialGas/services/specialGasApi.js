import { apiBlob, apiJson } from '@/services/apiClient.js'

const prefix = '/domains/special-gas'

export const listMaterials = () => apiJson(`${prefix}/materials`)
export const listEquipmentTemplates = () => apiJson(`${prefix}/equipment-templates`)
export const listScenarios = () => apiJson(`${prefix}/scenarios`)
export const validateTelemetryReplay = (samples) => apiJson(`${prefix}/telemetry/replay`, { method: 'POST', body: JSON.stringify({ samples }) })
export const createScenario = (payload) => apiJson(`${prefix}/scenarios`, { method: 'POST', body: JSON.stringify(payload) })
export const startAnalysisRun = (scenarioId) => apiJson(`${prefix}/analysis-runs`, { method: 'POST', body: JSON.stringify({ scenarioId }) })
export const getAnalysisRun = (runId) => apiJson(`${prefix}/analysis-runs/${encodeURIComponent(runId)}`)
export const listRunEvidence = (runId) => apiJson(`${prefix}/analysis-runs/${encodeURIComponent(runId)}/evidence`)
export const downloadSpecialGasReport = (runId, extra = {}) => apiBlob(`${prefix}/reports/docx`, { method: 'POST', body: JSON.stringify({ runId, ...extra }) })
export const downloadSpecialGasReportPdf = (runId, extra = {}) => apiBlob(`${prefix}/reports/pdf`, { method: 'POST', body: JSON.stringify({ runId, ...extra }) })
export const runTradeoff = (runId, payload = {}) => apiJson(`${prefix}/analysis-runs/${encodeURIComponent(runId)}/tradeoff`, { method: 'POST', body: JSON.stringify(payload) })
export const runUncertainty = (runId, payload = {}) => apiJson(`${prefix}/analysis-runs/${encodeURIComponent(runId)}/uncertainty`, { method: 'POST', body: JSON.stringify(payload) })
export const exportKnowledgePack = () => apiBlob(`${prefix}/knowledge-pack/export`, { method: 'POST', body: JSON.stringify({}) })
export const importKnowledgePack = (packBase64, confirm = 'IMPORT_S4JPACK') => apiJson(`${prefix}/knowledge-pack/import`, { method: 'POST', body: JSON.stringify({ packBase64, confirm }) })
export const listRelatedCases = (runId, limit = 5) => apiJson(`${prefix}/analysis-runs/${encodeURIComponent(runId)}/related-cases?limit=${encodeURIComponent(limit)}`)
export const promoteRiskPoint = (runId, payload) => apiJson(`${prefix}/analysis-runs/${encodeURIComponent(runId)}/promote-risk-point`, { method: 'POST', body: JSON.stringify(payload) })
export const promoteMeasure = (runId, payload) => apiJson(`${prefix}/analysis-runs/${encodeURIComponent(runId)}/promote-measure`, { method: 'POST', body: JSON.stringify(payload) })
export const listMeasures = (query = {}) => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, value)
  const suffix = params.toString() ? `?${params}` : ''
  return apiJson(`/measures${suffix}`)
}
export const updateMeasure = (id, payload) => apiJson(`/measures/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) })

