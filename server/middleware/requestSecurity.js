import { resolveAccessPolicy } from '../auth/accessPolicy.js'
import { hasPermission } from '../auth/permissions.js'

const PASSWORD_CHANGE_ALLOWLIST = [
  ['GET', /^\/api\/auth\/me$/],
  ['POST', /^\/api\/auth\/logout$/],
  ['POST', /^\/api\/auth\/change-password$/],
  ['POST', /^\/api\/auth\/recovery\/challenge$/]
]

function allowsPasswordChangeSession(method, pathname) {
  const normalizedMethod = String(method || 'GET').toUpperCase()
  return PASSWORD_CHANGE_ALLOWLIST.some(([ruleMethod, pattern]) => ruleMethod === normalizedMethod && pattern.test(pathname))
}

function writeDeniedAudit(audit, req, pathname, reason, auth) {
  audit?.write({
    userId: auth?.user?.id || null,
    username: auth?.user?.username || '',
    action: 'request.access',
    targetType: 'api',
    targetId: pathname,
    outcome: 'denied',
    requestId: String(req.headers?.['x-request-id'] || ''),
    details: { method: req.method, reason }
  })
}

export function createRequestSecurity({ sessionService, sendJson, audit }) {
  return Object.freeze({
    async guard(req, res, pathname) {
      const policy = resolveAccessPolicy(req.method, pathname)
      if (policy.public) return { allowed: true, auth: null }

      const auth = sessionService.authenticate(req)
      if (!auth) {
        writeDeniedAudit(audit, req, pathname, 'authentication-required', null)
        sendJson(res, 401, { code: 'AUTH_REQUIRED', message: '请先登录。' })
        return { allowed: false, auth: null }
      }

      if (auth.user?.mustChangePassword && !allowsPasswordChangeSession(req.method, pathname)) {
        writeDeniedAudit(audit, req, pathname, 'password-change-required', auth)
        sendJson(res, 403, { code: 'PASSWORD_CHANGE_REQUIRED', message: '请先修改密码。' })
        return { allowed: false, auth }
      }

      if (policy.permission && !hasPermission(auth.user, policy.permission)) {
        writeDeniedAudit(audit, req, pathname, `missing-permission:${policy.permission}`, auth)
        sendJson(res, 403, { code: 'PERMISSION_DENIED', message: '权限不足。' })
        return { allowed: false, auth }
      }

      if (policy.csrf && !sessionService.verifyCsrf(req, auth)) {
        writeDeniedAudit(audit, req, pathname, 'csrf-invalid', auth)
        sendJson(res, 403, { code: 'CSRF_INVALID', message: '请求安全校验失败，请刷新页面后重试。' })
        return { allowed: false, auth }
      }

      req.auth = auth
      return { allowed: true, auth }
    }
  })
}
