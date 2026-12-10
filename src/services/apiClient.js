const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

let csrfToken = ''
let unauthorizedHandler = null

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'API_ERROR', details = null, cause } = {}) {
    super(message, cause ? { cause } : undefined)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
    // v1.2（B2）：traceId 提升为顶层属性，便于 UI 展示给用户反馈
    this.traceId = details?.traceId || null
  }
}

export function setCsrfToken(value) {
  csrfToken = String(value || '')
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = typeof handler === 'function' ? handler : null
}

function apiPath(path) {
  const value = String(path || '')
  if (value.startsWith('/api/')) return value
  return `/api${value.startsWith('/') ? value : `/${value}`}`
}

function plainHeaders(value) {
  if (!value) return {}
  if (typeof Headers === 'function' && value instanceof Headers) return Object.fromEntries(value.entries())
  if (Array.isArray(value)) return Object.fromEntries(value)
  return { ...value }
}

async function readErrorPayload(response) {
  try {
    return await response.json()
  } catch {
    try {
      const message = await response.text()
      return message ? { message } : {}
    } catch {
      return {}
    }
  }
}

export async function apiFetch(path, options = {}) {
  const url = apiPath(path)
  const method = String(options.method || 'GET').toUpperCase()
  const headers = plainHeaders(options.headers)
  if (options.body != null && !(typeof FormData === 'function' && options.body instanceof FormData)) {
    if (!Object.keys(headers).some((key) => key.toLowerCase() === 'content-type')) {
      headers['Content-Type'] = 'application/json'
    }
  }
  if (!SAFE_METHODS.has(method) && url !== '/api/auth/login' && csrfToken) {
    headers['X-CSRF-Token'] = csrfToken
  }

  let response
  try {
    response = await fetch(url, {
      ...options,
      method,
      credentials: 'include',
      headers
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new ApiError('无法连接后端服务，请确认后端已启动。', {
      status: 0,
      code: 'NETWORK_ERROR',
      cause: error
    })
  }

  if (!response.ok) {
    const payload = await readErrorPayload(response)
    const error = new ApiError(payload.message || `请求失败：${response.status}`, {
      status: response.status,
      code: payload.code || 'HTTP_ERROR',
      details: payload
    })
    if (response.status === 401) unauthorizedHandler?.(error)
    throw error
  }
  return response
}

export async function apiJson(path, options = {}) {
  const response = await apiFetch(path, options)
  if (response.status === 204) return null
  try {
    return await response.json()
  } catch (error) {
    throw new ApiError('后端返回了无法解析的数据。', {
      status: response.status,
      code: 'INVALID_RESPONSE',
      cause: error
    })
  }
}

export async function apiBlob(path, options = {}) {
  const response = await apiFetch(path, options)
  return response.blob()
}
