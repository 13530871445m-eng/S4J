export const SIDECAR_PROTOCOL = 'sidecar.v1'
export const SIDECAR_TOKEN_HEADER = 'X-S4J-Sidecar-Token'
export const SIDECAR_HOST = '127.0.0.1'

export const SIDECAR_ENDPOINTS = Object.freeze({
  health: { method: 'GET', path: '/health' },
  specialGas: { method: 'POST', path: '/v1/special-gas' },
  similarity: { method: 'POST', path: '/v1/similarity' },
  bn: { method: 'POST', path: '/v1/bn' },
  causal: { method: 'POST', path: '/v1/causal' },
  causalStructural: { method: 'POST', path: '/v1/causal-structural' },
  trend: { method: 'POST', path: '/v1/trend' },
  reportExtract: { method: 'POST', path: '/v1/report/extract' },
  cancel: { method: 'POST', path: '/v1/cancel' },
  shutdown: { method: 'POST', path: '/v1/shutdown' }
})

export const SIDECAR_SERVICE_PATHS = Object.freeze({
  'special-gas': SIDECAR_ENDPOINTS.specialGas.path,
  similarity: SIDECAR_ENDPOINTS.similarity.path,
  bn: SIDECAR_ENDPOINTS.bn.path,
  causal: SIDECAR_ENDPOINTS.causal.path,
  'causal-structural': SIDECAR_ENDPOINTS.causalStructural.path,
  trend: SIDECAR_ENDPOINTS.trend.path,
  'report-extract': SIDECAR_ENDPOINTS.reportExtract.path
})

export const SIDECAR_STATUS = Object.freeze({
  OK: 200,
  BUSINESS: 400,
  UNPROCESSABLE: 422,
  UNAUTHORIZED: 401,
  CANCELLED: 499,
  UNAVAILABLE: 503
})

export class PythonServiceBusinessError extends Error {
  constructor(message, { code = 'PYTHON_SERVICE_BUSINESS_ERROR', statusCode = SIDECAR_STATUS.BUSINESS, details = null } = {}) {
    super(message)
    this.name = 'PythonServiceBusinessError'
    this.code = code
    this.statusCode = statusCode
    this.details = details
  }
}

export class PythonServiceUnavailableError extends Error {
  constructor(message, { code = 'PYTHON_SERVICE_UNAVAILABLE', statusCode = SIDECAR_STATUS.UNAVAILABLE, details = null } = {}) {
    super(message)
    this.name = 'PythonServiceUnavailableError'
    this.code = code
    this.statusCode = statusCode
    this.details = details
  }
}

export class PythonServiceCancelledError extends Error {
  constructor(message = 'Python 计算已取消。', { code = 'PYTHON_SERVICE_CANCELLED', statusCode = SIDECAR_STATUS.CANCELLED } = {}) {
    super(message)
    this.name = 'PythonServiceCancelledError'
    this.code = code
    this.statusCode = statusCode
  }
}

export function parseSidecarReadyLine(line) {
  const text = String(line || '').trim()
  if (!text) return null
  let payload
  try {
    payload = JSON.parse(text)
  } catch {
    return null
  }
  if (!payload || payload.ready !== true) return null
  const port = Number(payload.port)
  const pid = Number(payload.pid)
  if (!Number.isInteger(port) || port <= 0 || !Number.isInteger(pid) || pid <= 0) return null
  if (payload.protocol !== SIDECAR_PROTOCOL) return null
  return { ready: true, port, pid, protocol: SIDECAR_PROTOCOL }
}

export function mapSidecarHttpStatus(statusCode, payload = {}) {
  const status = Number(statusCode)
  const message = String(payload?.message || payload?.error || 'Python sidecar 请求失败。')
  const code = payload?.code
  if (status === SIDECAR_STATUS.OK) return { ok: true, payload }
  if (status === SIDECAR_STATUS.BUSINESS || status === SIDECAR_STATUS.UNPROCESSABLE) {
    return { ok: false, error: new PythonServiceBusinessError(message, { code: code || 'PYTHON_SERVICE_BUSINESS_ERROR', statusCode: status, details: payload }) }
  }
  if (status === SIDECAR_STATUS.CANCELLED) {
    return { ok: false, error: new PythonServiceCancelledError(message, { code: code || 'PYTHON_SERVICE_CANCELLED' }) }
  }
  if (status === SIDECAR_STATUS.UNAVAILABLE) {
    return { ok: false, error: new PythonServiceUnavailableError(message, { code: code || 'PYTHON_SERVICE_UNAVAILABLE', details: payload }) }
  }
  const error = new Error(message)
  error.code = code || 'PYTHON_SERVICE_FAILED'
  error.statusCode = status
  return { ok: false, error }
}

export function shouldRestartSidecarOnError() {
  return false
}
