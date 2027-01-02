import { describe, expect, it, vi } from 'vitest'
import { Router } from '../routes/router.js'
import registerSpecialGas from '../routes/specialGas.js'

function createHarness() {
  const sent = []
  const service = {
    listMaterials: vi.fn(() => [{ id: 'h2' }]),
    listEquipmentTemplates: vi.fn(() => [{ id: 'cabinet' }]),
    listScenarios: vi.fn(() => [{ id: 's-1' }]),
    createScenario: vi.fn(() => ({ id: 's-1', status: 'research' })),
    startAnalysis: vi.fn(() => ({ runId: 'run-1', promise: Promise.resolve() })),
    getAnalysisRun: vi.fn(() => ({ id: 'run-1', status: 'running' })),
    listEvidence: vi.fn(() => []),
    validateTelemetryReplay: vi.fn((samples) => ({ sourceType: 'file-replay', samples }))
  }
  const router = new Router()
  registerSpecialGas(router, { service, sendJson: (_res, status, body) => sent.push({ status, body }), sendAttachment: (_res, filename, buffer) => sent.push({ status: 200, body: { filename, size: buffer.length } }), readJsonBody: async (req) => req.body })
  return { router, service, sent }
}

describe('special gas API routes', () => {
  it('registers catalog, scenario, run, evidence and telemetry endpoints with permissions', async () => {
    const { router, service, sent } = createHarness()
    const req = { auth: { user: { id: 'analyst-1', permissions: ['workbench.read', 'analysis.run'] } } }
    await router.resolve('GET', '/api/domains/special-gas/materials').handler(req, {}, new URL('http://local/api/domains/special-gas/materials'), {})
    expect(sent.at(-1)).toEqual({ status: 200, body: { materials: [{ id: 'h2' }] } })
    await router.resolve('POST', '/api/domains/special-gas/scenarios').handler({ ...req, body: { materialId: 'h2' } }, {}, null, {})
    expect(service.createScenario).toHaveBeenCalledWith({ materialId: 'h2' }, { userId: 'analyst-1' })
    expect(sent.at(-1).status).toBe(201)
    await router.resolve('POST', '/api/domains/special-gas/analysis-runs').handler({ ...req, body: { scenarioId: 's-1' } }, {}, null, {})
    expect(service.startAnalysis).toHaveBeenCalledWith('s-1', { userId: 'analyst-1' })
    expect(sent.at(-1)).toMatchObject({ status: 202, body: { run: { id: 'run-1', status: 'running' } } })
  })

  it('refuses viewer writes and rejects artifact injection', async () => {
    const { router, sent } = createHarness()
    const viewer = { auth: { user: { id: 'viewer-1', permissions: ['workbench.read'] } }, body: { result: 'forged' } }
    await router.resolve('POST', '/api/domains/special-gas/scenarios').handler(viewer, {}, null, {})
    expect(sent.at(-1).status).toBe(403)
    const analyst = { auth: { user: { id: 'analyst-1', permissions: ['analysis.run'] } }, body: { scenarioId: 's-1', result: 'forged' } }
    await router.resolve('POST', '/api/domains/special-gas/analysis-runs').handler(analyst, {}, null, {})
    expect(sent.at(-1)).toMatchObject({ status: 400, body: { code: 'INVALID_ANALYSIS_REQUEST' } })
  })

  it('validates telemetry replay and keeps report export input limited to runId', async () => {
    const { router, service, sent } = createHarness()
    service.validateTelemetryReplay.mockReturnValue({ sourceType: 'file-replay', provenanceStatus: 'unverified' })
    const analyst = { auth: { user: { id: 'analyst-1', permissions: ['analysis.run', 'report.export'] } }, body: { samples: [{ recordedAt: '2026-07-15T00:00:00Z', signals: { ppm: 1 } }] } }
    await router.resolve('POST', '/api/domains/special-gas/telemetry/replay').handler(analyst, {}, null, {})
    expect(sent.at(-1)).toMatchObject({ status: 200, body: { replay: { sourceType: 'file-replay' } } })
    const invalid = { auth: analyst.auth, body: { runId: 'run-1', result: 'forged' } }
    await router.resolve('POST', '/api/domains/special-gas/reports/docx').handler(invalid, {}, null, {})
    expect(sent.at(-1)).toMatchObject({ status: 400, body: { code: 'INVALID_REPORT_REQUEST' } })
    service.createReport = vi.fn(async () => ({ filename: 'report.docx', buffer: Buffer.from('docx') }))
    const allowed = { auth: analyst.auth, body: { runId: 'run-1', compareRunId: 'run-2', sections: ['hazop'] } }
    await router.resolve('POST', '/api/domains/special-gas/reports/docx').handler(allowed, {}, null, {})
    expect(service.createReport).toHaveBeenCalled()
  })

  it('restricts copilot cloud-blocked toggle to system.manage and audits approvals', async () => {
    const audits = []
    const service = { listMaterials: vi.fn(() => []), listEquipmentTemplates: vi.fn(() => []), listScenarios: vi.fn(() => []) }
    const copilot = {
      setCloudBlocked: vi.fn((value) => ({ cloudBlocked: value })),
      approve: vi.fn(({ draftId }) => ({ id: draftId, reviewer: 'ming', runId: 'run-1', text: 'draft text', status: 'approved' })),
      chat: vi.fn(),
      discover: vi.fn()
    }
    const router = new Router()
    const sent = []
    registerSpecialGas(router, {
      service,
      specialGasCopilotService: copilot,
      audit: { write: (entry) => audits.push(entry) },
      sendJson: (_res, status, body) => sent.push({ status, body }),
      sendAttachment: () => {},
      readJsonBody: async (req) => req.body
    })
    const analyst = { auth: { user: { id: 'analyst-1', permissions: ['analysis.run'] } }, body: { cloudBlocked: false } }
    await router.resolve('POST', '/api/domains/special-gas/copilot/cloud-blocked').handler(analyst, {}, null, {})
    expect(sent.at(-1).status).toBe(403)
    const admin = { auth: { user: { id: 'admin-1', permissions: ['system.manage'] } }, body: { cloudBlocked: true } }
    await router.resolve('POST', '/api/domains/special-gas/copilot/cloud-blocked').handler(admin, {}, null, {})
    expect(sent.at(-1)).toEqual({ status: 200, body: { cloudBlocked: true } })
    expect(audits.at(-1)).toMatchObject({ action: 'special_gas.copilot.cloud_blocked', outcome: 'success' })
    const approver = { auth: { user: { id: 'reviewer-1', username: 'rev', permissions: ['data.edit'] } }, body: { draftId: 'draft-1', reviewer: 'rev', confirm: 'APPROVE_COPILOT_WRITE' } }
    await router.resolve('POST', '/api/domains/special-gas/copilot/approve').handler(approver, {}, null, {})
    expect(sent.at(-1).status).toBe(200)
    expect(audits.at(-1)).toMatchObject({ action: 'special_gas.copilot.approve', targetId: 'draft-1', outcome: 'success' })
  })

  it('audits tradeoff rescans and uncertainty runs', async () => {
    const audits = []
    const service = {
      listMaterials: vi.fn(() => []),
      runTradeoff: vi.fn(async () => ({ candidates: [{ voting: '1oo1' }], recommended: { voting: '1oo1', detectorLocation: 'room' } })),
      runUncertainty: vi.fn(async () => ({ method: 'lhs-sobol', iterations: 16, p50: 0.02 }))
    }
    const router = new Router()
    const sent = []
    registerSpecialGas(router, {
      service,
      audit: { write: (entry) => audits.push(entry) },
      sendJson: (_res, status, body) => sent.push({ status, body }),
      sendAttachment: () => {},
      readJsonBody: async (req) => req.body
    })
    const analyst = { auth: { user: { id: 'analyst-1', permissions: ['analysis.run'] } }, body: { votingPolicies: ['1oo1'] } }
    await router.resolve('POST', '/api/domains/special-gas/analysis-runs/run-1/tradeoff').handler(analyst, {}, null, { id: 'run-1' })
    expect(sent.at(-1).status).toBe(200)
    expect(audits.at(-1)).toMatchObject({ action: 'special_gas.interlock_tradeoff.rescan', targetId: 'run-1', outcome: 'success' })
    const uncertaintyReq = { auth: analyst.auth, body: { iterations: 16 } }
    await router.resolve('POST', '/api/domains/special-gas/analysis-runs/run-1/uncertainty').handler(uncertaintyReq, {}, null, { id: 'run-1' })
    expect(sent.at(-1).status).toBe(200)
    expect(audits.at(-1)).toMatchObject({ action: 'special_gas.uncertainty.run', targetId: 'run-1', outcome: 'success' })
  })

  it('requires an explicit confirmation token before importing a knowledge pack', async () => {
    const audits = []
    const service = { listMaterials: vi.fn(() => []), listEquipmentTemplates: vi.fn(() => []), listScenarios: vi.fn(() => []) }
    const router = new Router()
    const sent = []
    registerSpecialGas(router, {
      service,
      audit: { write: (entry) => audits.push(entry) },
      sendJson: (_res, status, body) => sent.push({ status, body }),
      sendAttachment: () => {},
      readJsonBody: async (req) => req.body
    })
    const importer = { auth: { user: { id: 'analyst-1', permissions: ['data.import'] } }, body: { packBase64: Buffer.from('x').toString('base64') } }
    await router.resolve('POST', '/api/domains/special-gas/knowledge-pack/import').handler(importer, {}, null, {})
    expect(sent.at(-1)).toMatchObject({ status: 400, body: { code: 'S4JPACK_CONFIRM_REQUIRED' } })
    const missingPack = { auth: importer.auth, body: { confirm: 'IMPORT_S4JPACK' } }
    await router.resolve('POST', '/api/domains/special-gas/knowledge-pack/import').handler(missingPack, {}, null, {})
    expect(sent.at(-1)).toMatchObject({ status: 400, body: { code: 'S4JPACK_REQUIRED' } })
    expect(audits.at(-1)).toMatchObject({ action: 'special_gas.knowledge_pack.import', outcome: 'failed' })
  })
})
