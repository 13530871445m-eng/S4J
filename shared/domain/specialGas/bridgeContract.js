export const SPECIAL_GAS_BRIDGE_SCHEMA_VERSION = 8
export const SPECIAL_GAS_BRIDGE_MIGRATION_NAME = 'special-gas-workbench-bridge-v1'

export const MEASURE_SOURCE_DOMAINS = Object.freeze(['accident', 'special-gas', 'risk-point'])
export const FINDING_KINDS = Object.freeze(['fmea', 'hazop', 'lopa-gap', 'interlock', 'rule-check', 'consequence'])
export const FINDING_TARGET_TYPES = Object.freeze(['risk-point', 'measure'])

export const BRIDGE_API = Object.freeze({
  promoteRiskPoint: {
    method: 'POST',
    path: '/api/domains/special-gas/analysis-runs/:id/promote-risk-point',
    permission: 'data.import',
    csrf: true
  },
  promoteMeasure: {
    method: 'POST',
    path: '/api/domains/special-gas/analysis-runs/:id/promote-measure',
    permission: 'data.edit',
    csrf: true
  },
  relatedCases: {
    method: 'GET',
    path: '/api/domains/special-gas/analysis-runs/:id/related-cases',
    permission: 'workbench.read',
    csrf: false
  },
  listMeasures: {
    method: 'GET',
    path: '/api/measures',
    permission: 'workbench.read',
    csrf: false
  },
  updateMeasure: {
    method: 'PUT',
    path: '/api/measures/:id',
    permission: 'data.edit',
    csrf: true
  }
})

export const REPORT_DOCX_ALLOWED_KEYS = Object.freeze(['runId', 'compareRunId', 'sections'])

export function isFindingKind(value) {
  return FINDING_KINDS.includes(String(value || ''))
}

export function isMeasureSourceDomain(value) {
  return MEASURE_SOURCE_DOMAINS.includes(String(value || ''))
}

export function assertReportDocxRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    const error = new Error('报告导出请求无效。')
    error.code = 'INVALID_REPORT_REQUEST'
    throw error
  }
  const keys = Object.keys(body)
  if (keys.some((key) => !REPORT_DOCX_ALLOWED_KEYS.includes(key)) || !String(body.runId || '').trim()) {
    const error = new Error('报告导出只允许提交 runId、compareRunId 与 sections。')
    error.code = 'INVALID_REPORT_REQUEST'
    throw error
  }
  if (body.compareRunId !== undefined && !String(body.compareRunId || '').trim()) {
    const error = new Error('compareRunId 无效。')
    error.code = 'INVALID_REPORT_REQUEST'
    throw error
  }
  if (body.sections !== undefined && !Array.isArray(body.sections)) {
    const error = new Error('sections 必须是数组。')
    error.code = 'INVALID_REPORT_REQUEST'
    throw error
  }
  return {
    runId: String(body.runId).trim(),
    compareRunId: body.compareRunId === undefined ? null : String(body.compareRunId).trim(),
    sections: body.sections === undefined ? null : body.sections.map((item) => String(item))
  }
}
