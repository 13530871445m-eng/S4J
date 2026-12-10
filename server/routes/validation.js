import { hasPermission } from '../auth/permissions.js'

const REVIEW_DECISIONS = new Set(['accept-a', 'accept-b', 'merge', 'insufficient'])
const PRE_DECISION_FORBIDDEN_KEY = /algorithm|score|rank|modelAnswer|modelOutput/i

function sendDenied(sendJson, req, res) {
  sendJson(res, req.auth?.user ? 403 : 401, {
    code: req.auth?.user ? 'PERMISSION_DENIED' : 'AUTH_REQUIRED',
    message: req.auth?.user ? '权限不足。' : '请先登录。'
  })
}

function requirePermission(sendJson, req, res, permission) {
  if (hasPermission(req.auth?.user, permission)) return true
  sendDenied(sendJson, req, res)
  return false
}

function sanitizePreDecision(value) {
  if (Array.isArray(value)) return value.map(sanitizePreDecision)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !PRE_DECISION_FORBIDDEN_KEY.test(key))
    .map(([key, child]) => [key, sanitizePreDecision(child)]))
}

function validateReview(body) {
  const caseId = String(body?.caseId || '').trim()
  const decision = String(body?.decision || '').trim()
  const rationale = String(body?.rationale || '').trim()
  if (!caseId) return { error: '必须指定复核案例。' }
  if (!REVIEW_DECISIONS.has(decision)) return { error: '复核决定无效。' }
  if (!rationale) return { error: '必须填写复核理由。' }
  if (decision === 'merge') {
    const merged = body?.mergedAnnotation
    if (!merged || !Array.isArray(merged.retrievalJudgments) || !Array.isArray(merged.trace?.nodes) || !Array.isArray(merged.trace?.edges)) {
      return { error: '合并决定必须提交完整的结构化合并标注。' }
    }
  }
  return { caseId, decision, rationale, mergedAnnotation: body?.mergedAnnotation || null }
}

function sendServiceError(sendJson, res, error) {
  const status = {
    VALIDATION_NOT_READY: 409,
    VALIDATION_ARTIFACTS_REQUIRED: 409,
    VALIDATION_RELEASE_INVALID: 409,
    REVIEW_IMMUTABLE: 409,
    REVIEW_CASE_NOT_SELECTED: 400,
    VALIDATION_NOT_FOUND: 404
  }[error?.code] || 500
  sendJson(res, status, {
    code: error?.code || 'VALIDATION_ERROR',
    message: status === 500 ? '验证操作失败。' : error.message
  })
}

async function runService(sendJson, res, operation, onSuccess) {
  try {
    const result = await operation()
    onSuccess(result)
  } catch (error) {
    sendServiceError(sendJson, res, error)
  }
}

export default function registerValidation(router, { service, sendJson, readJsonBody }) {
  if (!service) throw new Error('Validation route service is required')

  router.get('/api/validation/projects', (req, res) => {
    if (!requirePermission(sendJson, req, res, 'validation.annotate')) return
    sendJson(res, 200, { items: service.listProjects() })
  })

  router.post('/api/validation/projects', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'validation.run')) return
    const body = await readJsonBody(req)
    await runService(sendJson, res,
      () => service.createProject(body, { userId: req.auth.user.id }),
      (project) => sendJson(res, 201, { project }))
  })

  router.get('/api/validation/projects/:id/cases', (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'validation.annotate')) return
    sendJson(res, 200, { items: service.listReviewCases(params.id) })
  })

  router.get('/api/validation/projects/:id/cases/:caseId', (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'validation.annotate')) return
    const includeAlgorithm = Boolean(service.hasReviewDecision(params.id, params.caseId))
    const packet = service.getReviewPacket(params.id, params.caseId, { includeAlgorithm })
    if (!packet) {
      sendJson(res, 404, { message: '复核案例不存在。' })
      return
    }
    sendJson(res, 200, {
      packet: includeAlgorithm ? packet : sanitizePreDecision(packet),
      notice: 'AI 标注仅用于内部验证，不代表独立专业人员结论。'
    })
  })

  router.post('/api/validation/projects/:id/annotations', async (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'validation.annotate')) return
    const body = await readJsonBody(req)
    await runService(sendJson, res,
      () => service.importAnnotations(params.id, body, { userId: req.auth.user.id }),
      (result) => sendJson(res, 200, { result }))
  })

  router.post('/api/validation/projects/:id/reviews', async (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'validation.annotate')) return
    const review = validateReview(await readJsonBody(req))
    if (review.error) {
      sendJson(res, 400, { message: review.error })
      return
    }
    await runService(sendJson, res,
      () => service.saveReviewDecision(params.id, review.caseId, {
        reviewerId: req.auth.user.id,
        decision: review.decision,
        rationale: review.rationale,
        mergedAnnotation: review.mergedAnnotation
      }),
      (decision) => sendJson(res, 200, { decision }))
  })

  router.post('/api/validation/projects/:id/freeze', async (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'validation.run')) return
    const body = await readJsonBody(req)
    await runService(sendJson, res,
      () => service.freezeProject(params.id, body, { userId: req.auth.user.id }),
      (result) => sendJson(res, 200, { result }))
  })

  router.post('/api/validation/projects/:id/run', async (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'validation.run')) return
    const body = await readJsonBody(req)
    await runService(sendJson, res,
      () => service.runProject(params.id, body, { userId: req.auth.user.id }),
      (result) => sendJson(res, 200, { result }))
  })

  router.get('/api/validation/reports/:id', (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'validation.read')) return
    const report = service.getReleasedReport(params.id)
    if (!report) {
      sendJson(res, 404, { message: '已发布验证报告不存在。' })
      return
    }
    sendJson(res, 200, { report })
  })

  router.post('/api/validation/reports/:id/release', async (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'validation.release')) return
    const body = await readJsonBody(req)
    await runService(sendJson, res,
      () => service.releaseReport(params.id, body, { userId: req.auth.user.id }),
      (result) => sendJson(res, 200, { result }))
  })
}

export { PRE_DECISION_FORBIDDEN_KEY, REVIEW_DECISIONS, sanitizePreDecision, sendServiceError, validateReview }
