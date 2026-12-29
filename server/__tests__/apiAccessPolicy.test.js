import { describe, expect, it } from 'vitest'

import { resolveAccessPolicy, UNREGISTERED_ROUTE_PERMISSION } from '../auth/accessPolicy.js'
import { createRequestSecurity } from '../middleware/requestSecurity.js'
import { buildApiRouter } from '../routes/index.js'
import { AUTH_PERMISSIONS } from '../auth/schema.js'

const POLICY_CASES = [
  ['GET', '/api/health', true, null, false],
  ['POST', '/api/auth/login', true, null, false],
  ['POST', '/api/auth/recovery/question', true, null, false],
  ['POST', '/api/auth/recovery/reset', true, null, false],
  ['GET', '/api/auth/me', false, null, false],
  ['POST', '/api/auth/logout', false, null, true],
  ['POST', '/api/auth/change-password', false, null, true],
  ['POST', '/api/auth/recovery/challenge', false, null, true],

  ['GET', '/api/users', false, 'users.manage', false],
  ['POST', '/api/users', false, 'users.manage', true],
  ['PATCH', '/api/users/user-1', false, 'users.manage', true],
  ['POST', '/api/users/user-1/reset-password', false, 'users.manage', true],
  ['POST', '/api/users/user-1/revoke-sessions', false, 'users.manage', true],
  ['GET', '/api/audit-logs', false, 'audit.read', false],

  ['GET', '/api/workbench/trust', false, 'workbench.read', false],
  ['GET', '/api/workbench/overview', false, 'workbench.read', false],
  ['GET', '/api/workbench/accidents', false, 'workbench.read', false],
  ['POST', '/api/workbench/analysis', false, 'analysis.run', true],
  ['GET', '/api/workbench/analysis/28/status', false, 'workbench.read', false],
  ['POST', '/api/workbench/report/docx', false, 'report.export', true],
  ['GET', '/api/workbench/telemetry/capabilities', false, 'monitor.read', false],
  ['GET', '/api/workbench/telemetry/snapshot', false, 'monitor.read', false],
  ['POST', '/api/workbench/telemetry/replay', false, 'warning.manage', true],
  ['GET', '/api/workbench/telemetry/history', false, 'monitor.read', false],
  ['GET', '/api/workbench/warnings', false, 'monitor.read', false],
  ['POST', '/api/workbench/warnings/1/ack', false, 'warning.ack', true],
  ['POST', '/api/workbench/warnings/1/actions', false, 'warning.manage', true],

  ['GET', '/api/scenario/catalog', false, 'workbench.read', false],
  ['POST', '/api/scenario/trace/evaluate', false, 'analysis.run', true],
  ['POST', '/api/scenario/warning/evaluate', false, 'analysis.run', true],
  ['POST', '/api/scenario/barrier/evaluate', false, 'analysis.run', true],
  ['POST', '/api/scenario/report/docx', false, 'report.export', true],

  ['GET', '/api/bootstrap', false, 'workbench.read', false],
  ['GET', '/api/accidents', false, 'workbench.read', false],
  ['GET', '/api/gold-cases', false, 'workbench.read', false],
  ['GET', '/api/gold-cases/23', false, 'workbench.read', false],
  ['POST', '/api/gold-cases/23/apply', false, 'data.edit', true],
  ['GET', '/api/source-backed-drafts', false, 'workbench.read', false],
  ['GET', '/api/source-backed-drafts/9', false, 'workbench.read', false],
  ['POST', '/api/source-backed-drafts/9/apply', false, 'data.edit', true],
  ['GET', '/api/accidents/curation-queue', false, 'workbench.read', false],
  ['GET', '/api/accidents/snapshot-status', false, 'workbench.read', false],
  ['POST', '/api/accidents/export-snapshot', false, 'data.edit', true],
  ['GET', '/api/accidents/28', false, 'workbench.read', false],
  ['GET', '/api/accidents/28/measures', false, 'workbench.read', false],
  ['GET', '/api/accidents/28/sessions', false, 'workbench.read', false],
  ['GET', '/api/accidents/28/five-why', false, 'workbench.read', false],
  ['PUT', '/api/accidents/28', false, 'data.edit', true],
  ['POST', '/api/accidents/28/measures', false, 'data.edit', true],
  ['POST', '/api/accidents/28/sessions', false, 'data.edit', true],
  ['PUT', '/api/accidents/28/five-why', false, 'data.edit', true],
  ['POST', '/api/accidents/28/investigation-report', false, 'report.export', true],
  ['DELETE', '/api/accidents/28', false, 'data.clear', true],
  ['POST', '/api/accidents/import', false, 'data.import', true],
  ['DELETE', '/api/accidents', false, 'data.clear', true],
  ['GET', '/api/risk-points', false, 'workbench.read', false],
  ['POST', '/api/risk-points', false, 'data.import', true],
  ['PUT', '/api/risk-points/R-1', false, 'data.import', true],
  ['DELETE', '/api/risk-points/R-1', false, 'data.clear', true],
  ['DELETE', '/api/workspace', false, 'data.clear', true],

  ['GET', '/api/lec/config', false, 'workbench.read', false],
  ['PUT', '/api/lec/config', false, 'model.manage', true],
  ['GET', '/api/ai/config', false, 'model.manage', false],
  ['PUT', '/api/ai/config', false, 'model.manage', true],
  ['POST', '/api/ai/trace', false, 'analysis.run', true],
  ['POST', '/api/ai/predict', false, 'analysis.run', true],
  ['POST', '/api/ai/solution', false, 'analysis.run', true],

  ['GET', '/api/agent/sessions', false, 'agent.use', false],
  ['POST', '/api/agent/sessions', false, 'agent.use', true],
  ['GET', '/api/agent/sessions/s-1/messages', false, 'agent.use', false],
  ['POST', '/api/agent/sessions/s-1/messages', false, 'agent.use', true],
  ['PATCH', '/api/agent/sessions/s-1', false, 'agent.use', true],
  ['DELETE', '/api/agent/sessions/s-1', false, 'agent.use', true],
  ['GET', '/api/agent/runs/r-1', false, 'agent.use', false],
  ['GET', '/api/agent/runs/r-1/events', false, 'agent.use', false],
  ['POST', '/api/agent/runs/r-1/cancel', false, 'agent.use', true],
  ['POST', '/api/agent/runs/r-1/confirmations', false, 'agent.use', true],
  ['GET', '/api/agent/artifacts/a-1', false, 'agent.use', false],

  ['GET', '/api/ai/providers', false, 'model.manage', false],
  ['POST', '/api/ai/providers', false, 'model.manage', true],
  ['PATCH', '/api/ai/providers/p-1', false, 'model.manage', true],
  ['DELETE', '/api/ai/providers/p-1', false, 'model.manage', true],
  ['POST', '/api/ai/providers/p-1/test', false, 'model.manage', true],

  ['POST', '/api/reports/parse', false, 'data.import', true],
  ['GET', '/api/trace/full/28', false, 'analysis.run', false],
  ['POST', '/api/trace/cache/clear', false, 'system.manage', true],
  ['POST', '/api/trace/reverse', false, 'analysis.run', true],
  ['POST', '/api/predict/forward', false, 'analysis.run', true],

  ['POST', '/api/bn/infer', false, 'analysis.run', true],
  ['POST', '/api/bn/intervene', false, 'analysis.run', true],
  ['POST', '/api/bn/inference', false, 'analysis.run', true],
  ['POST', '/api/bn/intervention', false, 'analysis.run', true],
  ['POST', '/api/bn/mpe', false, 'analysis.run', true],
  ['POST', '/api/sensor/refresh', false, 'analysis.run', true],
  ['POST', '/api/gnn/similar', false, 'analysis.run', true],
  ['GET', '/api/validation/summary', false, 'validation.read', false],

  ['GET', '/api/gnn/export', false, 'model.manage', false],
  ['GET', '/api/gnn/dependencies', false, 'model.manage', false],
  ['POST', '/api/gnn/train', false, 'model.manage', true],
  ['POST', '/api/gnn/infer', false, 'model.manage', true],
  ['GET', '/api/gnn/inference/status', false, 'model.manage', false],
  ['GET', '/api/gnn/runs', false, 'model.manage', false],
  ['GET', '/api/gnn/train/run-1', false, 'model.manage', false],

  ['POST', '/api/semantic/similarity', false, 'analysis.run', true],
  ['POST', '/api/trend/forecast', false, 'analysis.run', true],
  ['POST', '/api/causal/counterfactual', false, 'analysis.run', true],
  ['GET', '/api/deps/check', false, 'system.manage', false],

  ['GET', '/api/domains/special-gas/materials', false, 'workbench.read', false],
  ['GET', '/api/domains/special-gas/equipment-templates', false, 'workbench.read', false],
  ['GET', '/api/domains/special-gas/scenarios', false, 'workbench.read', false],
  ['POST', '/api/domains/special-gas/scenarios', false, 'analysis.run', true],
  ['POST', '/api/domains/special-gas/analysis-runs', false, 'analysis.run', true],
  ['GET', '/api/domains/special-gas/analysis-runs/run-1', false, 'workbench.read', false],
  ['GET', '/api/domains/special-gas/analysis-runs/run-1/evidence', false, 'workbench.read', false],
  ['POST', '/api/domains/special-gas/analysis-runs/run-1/promote-risk-point', false, 'data.import', true],
  ['POST', '/api/domains/special-gas/analysis-runs/run-1/promote-measure', false, 'data.edit', true],
  ['GET', '/api/domains/special-gas/analysis-runs/run-1/related-cases', false, 'workbench.read', false],
  ['GET', '/api/measures', false, 'workbench.read', false],
  ['PUT', '/api/measures/measure-1', false, 'data.edit', true],
  ['POST', '/api/domains/special-gas/telemetry/replay', false, 'analysis.run', true],
  ['POST', '/api/domains/special-gas/reports/docx', false, 'report.export', true],
  ['POST', '/api/domains/special-gas/reports/pdf', false, 'report.export', true],
  ['POST', '/api/domains/special-gas/analysis-runs/run-1/tradeoff', false, 'analysis.run', true],
  ['GET', '/api/domains/special-gas/copilot/status', false, 'workbench.read', false],
  ['POST', '/api/domains/special-gas/copilot/chat', false, 'analysis.run', true],
  ['POST', '/api/domains/special-gas/copilot/approve', false, 'data.edit', true],
  ['POST', '/api/domains/special-gas/knowledge-pack/export', false, 'report.export', true],
  ['POST', '/api/domains/special-gas/knowledge-pack/import', false, 'data.import', true],

  ['GET', '/api/validation/projects', false, 'validation.read', false],
  ['GET', '/api/validation/projects/v-1/cases', false, 'validation.read', false],
  ['GET', '/api/validation/projects/v-1/cases/case-1', false, 'validation.read', false],
  ['POST', '/api/validation/projects', false, 'validation.run', true],
  ['POST', '/api/validation/projects/v-1/annotations', false, 'validation.annotate', true],
  ['POST', '/api/validation/projects/v-1/reviews', false, 'validation.annotate', true],
  ['POST', '/api/validation/projects/v-1/freeze', false, 'validation.run', true],
  ['POST', '/api/validation/projects/v-1/run', false, 'validation.run', true],
  ['GET', '/api/validation/reports/report-1', false, 'validation.read', false],
  ['POST', '/api/validation/reports/report-1/release', false, 'validation.release', true]
]

describe('global API access policy', () => {
  it.each(POLICY_CASES)('%s %s resolves to the approved access boundary', (method, pathname, isPublic, permission, csrf) => {
    expect(resolveAccessPolicy(method, pathname)).toEqual({ public: isPublic, permission, csrf })
  })

  it('fails closed for unknown API paths even for authenticated admins', async () => {
    expect(resolveAccessPolicy('GET', '/api/not-yet-defined')).toEqual({
      public: false,
      permission: UNREGISTERED_ROUTE_PERMISSION,
      csrf: false
    })
    expect(resolveAccessPolicy('POST', '/api/not-yet-defined')).toEqual({
      public: false,
      permission: UNREGISTERED_ROUTE_PERMISSION,
      csrf: true
    })

    const responses = []
    const adminAuth = {
      user: {
        id: 'admin-1',
        username: 'admin',
        permissions: AUTH_PERMISSIONS.map(([key]) => key)
      },
      session: { id: 'session-admin' }
    }
    const guard = createRequestSecurity({
      sessionService: { authenticate: () => adminAuth, verifyCsrf: () => true },
      sendJson: (_res, statusCode, body) => responses.push({ statusCode, body }),
      audit: { write: () => {} }
    })

    const denied = await guard.guard({ method: 'GET', headers: {} }, {}, '/api/not-yet-defined')
    expect(denied.allowed).toBe(false)
    expect(responses.at(-1)).toMatchObject({ statusCode: 403, body: { code: 'PERMISSION_DENIED' } })
  })

  it('covers every route registered on the unified API router without falling through to fail-closed deny', () => {
    const noop = () => null
    const ctx = new Proxy({
      sendJson: noop,
      sendNoContent: noop,
      sendAttachment: noop,
      readJsonBody: async () => ({}),
      getAllAccidents: () => [],
      getAllRiskPoints: () => [],
      getDatasetSignature: () => 'sig',
      getCaseLibrarySignature: () => 'sig',
      getLecConfig: () => ({}),
      getAiConfig: () => ({}),
      summarizeAccimapValidation: () => ({}),
      specialGasReviewService: { listReviewCases: () => [], getReviewPacket: () => null, saveReview: async () => ({}) },
      specialGasValidationRunner: { freezeProject: async () => ({}), startRun: async () => ({}), getRun: () => null, getLatestReport: () => null },
      agent: { sessionRepo: {}, providerRepo: {}, coordinator: {}, eventBus: {}, confirmations: {}, artifacts: {}, executor: {}, uiIntentRegistry: {} }
    }, {
      get(target, key) { return key in target ? target[key] : noop }
    })
    const router = buildApiRouter(ctx)
    expect(router.routes.length).toBeGreaterThan(60)
    for (const route of router.routes) {
      const samplePath = route.pattern.replace(/:[^/]+/g, 'sample-id')
      const policy = resolveAccessPolicy(route.method, samplePath)
      expect(policy.permission, `Unregistered policy for ${route.method} ${route.pattern}`).not.toBe(UNREGISTERED_ROUTE_PERMISSION)
    }
  })

  it('allows only public requests or authenticated requests satisfying permission and CSRF checks', async () => {
    const responses = []
    const audits = []
    let auth = null
    let csrfValid = false
    const guard = createRequestSecurity({
      sessionService: {
        authenticate: () => auth,
        verifyCsrf: () => csrfValid
      },
      sendJson: (_res, statusCode, body) => responses.push({ statusCode, body }),
      audit: { write: (entry) => audits.push(entry) }
    })

    const healthReq = { method: 'GET', headers: {} }
    expect(await guard.guard(healthReq, {}, '/api/health')).toEqual({ allowed: true, auth: null })

    const anonymousReq = { method: 'GET', headers: {} }
    expect((await guard.guard(anonymousReq, {}, '/api/workbench/overview')).allowed).toBe(false)
    expect(responses.at(-1)).toMatchObject({ statusCode: 401 })

    auth = {
      user: { id: 'viewer-1', username: 'viewer', permissions: ['workbench.read'] },
      session: { id: 'session-1' }
    }
    const deniedReq = { method: 'POST', headers: {} }
    expect((await guard.guard(deniedReq, {}, '/api/workbench/analysis')).allowed).toBe(false)
    expect(responses.at(-1)).toMatchObject({ statusCode: 403 })

    auth.user.permissions.push('analysis.run')
    expect((await guard.guard(deniedReq, {}, '/api/workbench/analysis')).allowed).toBe(false)
    expect(responses.at(-1)).toMatchObject({ statusCode: 403, body: { code: 'CSRF_INVALID' } })

    csrfValid = true
    const allowedReq = { method: 'POST', headers: {} }
    expect(await guard.guard(allowedReq, {}, '/api/workbench/analysis')).toEqual({ allowed: true, auth })
    expect(allowedReq.auth).toBe(auth)
    expect(audits.some((entry) => entry.outcome === 'denied')).toBe(true)

    auth.user.mustChangePassword = true
    expect((await guard.guard({ method: 'GET', headers: {} }, {}, '/api/workbench/overview')).allowed).toBe(false)
    expect(responses.at(-1)).toMatchObject({ statusCode: 403, body: { code: 'PASSWORD_CHANGE_REQUIRED' } })
    expect((await guard.guard({ method: 'GET', headers: {} }, {}, '/api/auth/me')).allowed).toBe(true)
    expect((await guard.guard({ method: 'POST', headers: {} }, {}, '/api/auth/recovery/question')).allowed).toBe(true)
  })
})
