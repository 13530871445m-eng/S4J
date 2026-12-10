import { normalizeToolResult } from '../contracts.js'

export const READ_EXECUTION = Object.freeze({
  timeoutMs: 15000,
  maxOutputBytes: 65536,
  concurrencyGroup: 'agent-read',
  parallelizable: true,
  idempotent: true,
  maxRetries: 1
})

export const COMPUTE_EXECUTION = Object.freeze({
  timeoutMs: 120000,
  maxOutputBytes: 65536,
  concurrencyGroup: 'agent-compute',
  parallelizable: false,
  idempotent: true,
  maxRetries: 1
})

export function ok(data, { evidenceRefs = [], limitations = [], modelStatus = null, artifacts = [], uiIntents = [], metrics = {} } = {}) {
  return normalizeToolResult({
    status: 'success',
    data,
    evidenceRefs,
    limitations,
    modelStatus,
    artifacts,
    uiIntents,
    metrics,
    error: null
  })
}

export function unavailable(error, { limitations = [], evidenceRefs = [] } = {}) {
  return normalizeToolResult({
    status: 'unavailable',
    data: null,
    evidenceRefs,
    limitations: [...limitations, error?.message || String(error)],
    modelStatus: null,
    artifacts: [],
    uiIntents: [],
    metrics: {},
    error: { message: error?.message || String(error), code: error?.code || 'UNAVAILABLE' }
  })
}

export function toEvidenceRef(accidentId, field) {
  return `case:${accidentId}:${field}`
}

export function pickAccidentFields(accident) {
  if (!accident) return null
  return {
    accidentId: Number(accident.id),
    事故名称: accident['事故名称'] || '',
    事故类型: accident['事故类型'] || '',
    工艺设备: accident['工艺设备'] || '',
    直接原因: accident['直接原因'] || '',
    间接原因: accident['间接原因'] || '',
    事故等级: accident['事故等级'] || '',
    运营阶段: accident['运营阶段'] || ''
  }
}
