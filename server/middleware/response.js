import { sendJson } from '../httpUtils.js'

export const ErrorCode = {
  OK: 0,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  PAYLOAD_TOO_LARGE: 413,
  SERVER_ERROR: 500,
  VALIDATION_ERROR: 1001,
  RESOURCE_NOT_FOUND: 1002,
  SERVICE_UNAVAILABLE: 503,
}

export const ErrorMessage = {
  [ErrorCode.BAD_REQUEST]: '请求参数不合法。',
  [ErrorCode.VALIDATION_ERROR]: '请求数据校验失败。',
  [ErrorCode.UNAUTHORIZED]: '未认证，请提供有效凭据。',
  [ErrorCode.FORBIDDEN]: '无权限执行此操作。',
  [ErrorCode.NOT_FOUND]: '请求的资源不存在。',
  [ErrorCode.RESOURCE_NOT_FOUND]: '未找到对应记录。',
  [ErrorCode.SERVER_ERROR]: '服务器内部错误，请稍后重试。',
  [ErrorCode.SERVICE_UNAVAILABLE]: '服务暂时不可用，请稍后重试。',
}

export function ok(res, statusCode, data = null, message = 'success') {
  sendJson(res, statusCode, { code: ErrorCode.OK, data, message })
}

export function okWithBody(res, statusCode, body) {
  if (body && typeof body === 'object' && 'code' in body) {
    sendJson(res, statusCode, body)
  } else {
    ok(res, statusCode, body)
  }
}

export function fail(code, message) {
  return { code, message, data: null }
}

export function sendFail(res, statusCode, code) {
  const message = ErrorMessage[code] || '请求处理失败。'
  sendJson(res, statusCode, { code, message, data: null })
}
