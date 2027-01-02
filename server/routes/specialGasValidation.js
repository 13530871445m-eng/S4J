import { hasPermission } from '../auth/permissions.js'

function deny(sendJson, req, res) { sendJson(res, req.auth?.user ? 403 : 401, { code: req.auth?.user ? 'PERMISSION_DENIED' : 'AUTH_REQUIRED', message: '权限不足或尚未登录。' }) }
function requirePermission(sendJson, req, res, permission) { if (hasPermission(req.auth?.user, permission)) return true; deny(sendJson, req, res); return false }

export default function registerSpecialGasValidation(router, { specialGasReviewService, specialGasValidationRunner, sendJson, readJsonBody, sendAttachment } = {}) {
  if (!specialGasReviewService && !specialGasValidationRunner) return
  if (specialGasReviewService) {
    router.get('/api/domains/special-gas/validation/projects/:id/cases', (req, res, _url, params) => { if (!requirePermission(sendJson, req, res, 'validation.read')) return; sendJson(res, 200, { cases: specialGasReviewService.listReviewCases(params.id) }) })
    router.get('/api/domains/special-gas/validation/projects/:id/cases/:caseId', (req, res, _url, params) => { if (!requirePermission(sendJson, req, res, 'validation.read')) return; const packet = specialGasReviewService.getReviewPacket(params.id, params.caseId, { reviewerId: req.auth?.user?.id }); if (!packet) { sendJson(res, 404, { code: 'SPECIAL_GAS_VALIDATION_CASE_NOT_FOUND', message: '复核案例不存在。' }); return } sendJson(res, 200, { packet }) })
    router.post('/api/domains/special-gas/validation/projects/:id/reviews', async (req, res, _url, params) => { if (!requirePermission(sendJson, req, res, 'validation.annotate')) return; try { const decision = await specialGasReviewService.saveReview(params.id, await readJsonBody(req), { reviewerId: req.auth.user.id }); sendJson(res, 201, { decision }) } catch (error) { sendJson(res, error?.code === 'REVIEW_IMMUTABLE' ? 409 : 400, { code: error?.code || 'SPECIAL_GAS_REVIEW_INVALID', message: error?.message || '复核失败。' }) } })
  }
  if (specialGasValidationRunner) {
    router.post('/api/domains/special-gas/validation/projects/:id/freeze', async (req, res, _url, params) => { if (!requirePermission(sendJson, req, res, 'validation.run')) return; try { sendJson(res, 200, { project: await specialGasValidationRunner.freezeProject(params.id, { userId: req.auth.user.id }) }) } catch (error) { sendJson(res, 409, { code: error?.code || 'SPECIAL_GAS_VALIDATION_NOT_READY', message: error?.message || '验证尚未准备完成。' }) } })
    router.post('/api/domains/special-gas/validation/projects/:id/runs', async (req, res, _url, params) => { if (!requirePermission(sendJson, req, res, 'validation.run')) return; try { const run = await specialGasValidationRunner.startRun(params.id, { userId: req.auth.user.id }); if (run?.promise && typeof run.promise.catch === 'function') run.promise.catch(() => {}); sendJson(res, 202, { run }) } catch (error) { sendJson(res, 409, { code: error?.code || 'SPECIAL_GAS_VALIDATION_NOT_READY', message: error?.message || '验证尚未准备完成。' }) } })
    router.get('/api/domains/special-gas/validation/runs/:runId', (req, res, _url, params) => { if (!requirePermission(sendJson, req, res, 'validation.read')) return; const run = specialGasValidationRunner.getRun(params.runId, { userId: req.auth?.user?.id }); if (!run) { sendJson(res, 404, { code: 'SPECIAL_GAS_VALIDATION_RUN_NOT_FOUND', message: '验证运行不存在。' }); return } sendJson(res, 200, { run }) })
    router.get('/api/domains/special-gas/validation/projects/:id/reports/latest', (req, res, _url, params) => { if (!requirePermission(sendJson, req, res, 'validation.read')) return; const report = specialGasValidationRunner.getLatestReport(params.id, { userId: req.auth?.user?.id }); if (!report) { sendJson(res, 404, { code: 'SPECIAL_GAS_VALIDATION_REPORT_NOT_FOUND', message: '尚无验证报告。' }); return } sendJson(res, 200, { report }) })
  }
}

