import { describe, expect, it, vi } from 'vitest'

import { buildValidationRouter } from '../routes/index.js'
import { Router } from '../routes/router.js'
import registerValidation from '../routes/validation.js'

const rolePermissions = {
  viewer: ['validation.read'],
  analyst: ['validation.read'],
  reviewer: ['validation.read', 'validation.annotate'],
  admin: ['validation.read', 'validation.annotate', 'validation.run', 'validation.release']
}

function createService() {
  const decisions = new Map()
  return {
    listProjects: vi.fn(() => [{ id: 'project-1', status: 'annotations-complete' }]),
    listReviewCases: vi.fn(() => [{ caseId: 'case-1', selectionReason: 'dispute', reviewed: decisions.has('case-1') }]),
    getReviewPacket: vi.fn((_projectId, caseId, { includeAlgorithm }) => ({
      caseId,
      rawCase: { 事故名称: '反应釜爆炸', 直接原因: '冷却失效' },
      candidateRecords: [{ candidateId: 'real-1', fields: { 事故名称: '聚合釜爆炸' } }],
      roundA: { retrievalJudgments: [{ candidateId: 'real-1', grade: 3, reason: '机制相近' }], trace: { nodes: [], edges: [] } },
      roundB: { retrievalJudgments: [{ candidateId: 'real-1', grade: 1, reason: '设备不同' }], trace: { nodes: [], edges: [] } },
      differences: [{ type: 'retrieval-grade', candidateId: 'real-1' }],
      reviewDecision: decisions.get(caseId) || null,
      ...(includeAlgorithm ? {
        algorithmComparison: { rankedCandidates: [{ candidateId: 'real-1', rank: 1, score: 0.92 }] }
      } : {})
    })),
    hasReviewDecision: vi.fn((_projectId, caseId) => decisions.has(caseId)),
    saveReviewDecision: vi.fn((projectId, caseId, decision) => {
      decisions.set(caseId, { projectId, caseId, ...decision })
      return decisions.get(caseId)
    }),
    getReleasedReport: vi.fn((reportId) => reportId === 'released-1'
      ? { id: reportId, status: 'released', validationStatus: 'internally-validated' }
      : null),
    createProject: vi.fn((body) => ({ id: body.id || 'project-created', status: 'draft' })),
    importAnnotations: vi.fn(() => ({ imported: true })),
    freezeProject: vi.fn(() => ({ status: 'frozen' })),
    runProject: vi.fn(() => ({ status: 'failed', exitCode: 1 })),
    releaseReport: vi.fn(() => ({ status: 'released' }))
  }
}

function createHarness() {
  const router = new Router()
  const service = createService()
  registerValidation(router, {
    service,
    readJsonBody: async (req) => req.payload || {},
    sendJson: (res, statusCode, body) => { res.statusCode = statusCode; res.body = body }
  })
  return { router, service }
}

async function invoke(harness, method, pathname, { role = 'viewer', payload } = {}) {
  const match = harness.router.resolve(method, pathname)
  expect(match).not.toBeNull()
  const req = {
    payload,
    auth: {
      user: {
        id: `${role}-1`,
        username: role,
        roleId: role,
        permissions: rolePermissions[role]
      }
    }
  }
  const res = { statusCode: null, body: null }
  await match.handler(req, res, new URL(`http://localhost${pathname}`), match.params)
  return res
}

describe('validation routes', () => {
  it('registers the validation router in the server route-builder layer', () => {
    const service = createService()
    const router = buildValidationRouter({
      service,
      readJsonBody: async () => ({}),
      sendJson: () => {}
    })
    expect(router.routes.map((route) => `${route.method} ${route.pattern}`)).toEqual(expect.arrayContaining([
      'GET /api/validation/projects',
      'GET /api/validation/projects/:id/cases/:caseId',
      'POST /api/validation/projects/:id/reviews',
      'POST /api/validation/projects/:id/freeze',
      'POST /api/validation/reports/:id/release'
    ]))
  })

  it('limits project/review data to reviewer or admin while allowing released reports to read roles', async () => {
    const harness = createHarness()

    expect(await invoke(harness, 'GET', '/api/validation/projects', { role: 'viewer' })).toMatchObject({ statusCode: 403 })
    expect(await invoke(harness, 'GET', '/api/validation/projects', { role: 'analyst' })).toMatchObject({ statusCode: 403 })
    expect(await invoke(harness, 'GET', '/api/validation/projects', { role: 'reviewer' })).toMatchObject({
      statusCode: 200,
      body: { items: [{ id: 'project-1', status: 'annotations-complete' }] }
    })
    expect(await invoke(harness, 'GET', '/api/validation/reports/released-1', { role: 'viewer' })).toMatchObject({
      statusCode: 200,
      body: { report: { id: 'released-1', status: 'released' } }
    })
    expect(await invoke(harness, 'GET', '/api/validation/reports/draft-1', { role: 'analyst' })).toMatchObject({ statusCode: 404 })
  })

  it('shows raw evidence and both rounds but hides algorithm answers until a decision is saved', async () => {
    const harness = createHarness()
    const before = await invoke(harness, 'GET', '/api/validation/projects/project-1/cases/case-1', { role: 'reviewer' })

    expect(before.statusCode).toBe(200)
    expect(before.body.packet).toMatchObject({
      rawCase: { 事故名称: '反应釜爆炸' },
      roundA: expect.any(Object),
      roundB: expect.any(Object),
      differences: [{ type: 'retrieval-grade', candidateId: 'real-1' }]
    })
    expect(JSON.stringify(before.body)).not.toMatch(/algorithmComparison|rank|score|modelAnswer/i)

    expect(await invoke(harness, 'POST', '/api/validation/projects/project-1/reviews', {
      role: 'reviewer', payload: { caseId: 'case-1', decision: 'accept-a', rationale: '' }
    })).toMatchObject({ statusCode: 400 })

    const saved = await invoke(harness, 'POST', '/api/validation/projects/project-1/reviews', {
      role: 'reviewer', payload: { caseId: 'case-1', decision: 'accept-a', rationale: '第一轮证据与原文更一致。' }
    })
    expect(saved.statusCode).toBe(200)
    expect(harness.service.saveReviewDecision).toHaveBeenCalledWith('project-1', 'case-1', expect.objectContaining({
      reviewerId: 'reviewer-1', decision: 'accept-a'
    }))

    const after = await invoke(harness, 'GET', '/api/validation/projects/project-1/cases/case-1', { role: 'reviewer' })
    expect(after.body.packet.algorithmComparison).toMatchObject({ rankedCandidates: [{ rank: 1, score: 0.92 }] })
  })

  it('rejects immutable merge decisions unless they contain a complete merged annotation', async () => {
    const harness = createHarness()
    const incomplete = await invoke(harness, 'POST', '/api/validation/projects/project-1/reviews', {
      role: 'reviewer',
      payload: {
        caseId: 'case-1', decision: 'merge', rationale: '两轮需要合并。',
        mergedAnnotation: { notes: '只有说明，没有完整标注。' }
      }
    })

    expect(incomplete).toMatchObject({ statusCode: 400 })
    expect(harness.service.saveReviewDecision).not.toHaveBeenCalled()

    const mergedAnnotation = {
      informationSufficient: true,
      insufficiencyReason: '',
      retrievalJudgments: [],
      trace: { nodes: [], edges: [] },
      reviewNotes: '以第一轮为基础完成结构化合并。'
    }
    const complete = await invoke(harness, 'POST', '/api/validation/projects/project-1/reviews', {
      role: 'reviewer',
      payload: { caseId: 'case-1', decision: 'merge', rationale: '两轮需要合并。', mergedAnnotation }
    })

    expect(complete.statusCode).toBe(200)
    expect(harness.service.saveReviewDecision).toHaveBeenCalledWith('project-1', 'case-1', expect.objectContaining({
      decision: 'merge', mergedAnnotation
    }))
  })

  it('allows only administrators to create, freeze, run, and release validation artifacts', async () => {
    const harness = createHarness()

    expect(await invoke(harness, 'POST', '/api/validation/projects', { role: 'reviewer', payload: { id: 'new' } })).toMatchObject({ statusCode: 403 })
    expect(await invoke(harness, 'POST', '/api/validation/projects/project-1/freeze', { role: 'reviewer' })).toMatchObject({ statusCode: 403 })
    expect(await invoke(harness, 'POST', '/api/validation/projects/project-1/run', { role: 'reviewer' })).toMatchObject({ statusCode: 403 })
    expect(await invoke(harness, 'POST', '/api/validation/reports/report-1/release', { role: 'reviewer' })).toMatchObject({ statusCode: 403 })

    expect(await invoke(harness, 'POST', '/api/validation/projects', { role: 'admin', payload: { id: 'new' } })).toMatchObject({ statusCode: 201 })
    expect(await invoke(harness, 'POST', '/api/validation/projects/project-1/freeze', { role: 'admin' })).toMatchObject({ statusCode: 200, body: { result: { status: 'frozen' } } })
    expect(await invoke(harness, 'POST', '/api/validation/projects/project-1/run', { role: 'admin' })).toMatchObject({ statusCode: 200, body: { result: { exitCode: 1 } } })
    expect(await invoke(harness, 'POST', '/api/validation/reports/report-1/release', { role: 'admin' })).toMatchObject({ statusCode: 200, body: { result: { status: 'released' } } })
  })

  it('returns an explicit conflict instead of a server error when a validation gate is not ready', async () => {
    const harness = createHarness()
    harness.service.freezeProject.mockImplementationOnce(() => {
      const error = new Error('用户复核尚未完成。')
      error.code = 'VALIDATION_NOT_READY'
      throw error
    })

    expect(await invoke(harness, 'POST', '/api/validation/projects/project-1/freeze', { role: 'admin' })).toMatchObject({
      statusCode: 409,
      body: { code: 'VALIDATION_NOT_READY', message: '用户复核尚未完成。' }
    })
  })

  it('returns explicit conflicts for missing artifacts and invalid release targets', async () => {
    const harness = createHarness()
    harness.service.runProject.mockImplementationOnce(() => {
      const error = new Error('缺少算法工件。')
      error.code = 'VALIDATION_ARTIFACTS_REQUIRED'
      throw error
    })
    harness.service.releaseReport.mockImplementationOnce(() => {
      const error = new Error('模型登记不存在。')
      error.code = 'VALIDATION_RELEASE_INVALID'
      throw error
    })

    expect(await invoke(harness, 'POST', '/api/validation/projects/project-1/run', { role: 'admin' })).toMatchObject({
      statusCode: 409,
      body: { code: 'VALIDATION_ARTIFACTS_REQUIRED', message: '缺少算法工件。' }
    })
    expect(await invoke(harness, 'POST', '/api/validation/reports/report-1/release', { role: 'admin' })).toMatchObject({
      statusCode: 409,
      body: { code: 'VALIDATION_RELEASE_INVALID', message: '模型登记不存在。' }
    })
  })
})
