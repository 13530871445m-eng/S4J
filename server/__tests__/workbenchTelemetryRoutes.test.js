import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

import { Router } from '../routes/router.js'
import registerWorkbench from '../routes/workbench.js'
import { initializeTelemetrySchema } from '../services/workbench/telemetryRepository.js'

function createHarness() {
  const db = new DatabaseSync(':memory:')
  initializeTelemetrySchema(db)
  const sent = []
  const snapshot = {
    providerId: 'simulation-provider-v1',
    sourceType: 'simulation',
    timestamp: '2026-07-15T00:00:00.000Z',
    quality: 'degraded',
    scenarioId: 'step-change',
    seed: 42,
    signals: [{
      id: 'pressure',
      name: '关键设备压力',
      value: 2.2,
      unit: 'MPa',
      threshold: 1.8,
      status: 'alarm',
      quality: 'good',
      candidateNodes: [{ id: 'accimap:29', label: '设备故障', accimapLevel: 1, mappingMethod: 'telemetry-signal' }]
    }]
  }
  const provider = {
    getCapabilities: vi.fn(async () => ({ providerId: snapshot.providerId, available: true, sourceType: 'simulation', deterministic: true })),
    readSnapshot: vi.fn(async () => snapshot)
  }
  const router = new Router()
  registerWorkbench(router, {
    db,
    telemetryProviders: { simulation: provider },
    getAllAccidents: () => [{ id: 28, 事故名称: '压力异常事故', 事故类型: '泄漏', accimapCauses: [29] }],
    getDatasetSignature: () => 'dataset:telemetry',
    sendJson: (_res, statusCode, payload) => sent.push({ statusCode, payload }),
    readJsonBody: async (req) => req.body || {}
  })
  const req = (permissions, body = {}) => ({ auth: { user: { id: 'operator-1', permissions } }, body })
  return { db, router, sent, provider, req }
}

describe('workbench telemetry routes', () => {
  it('exposes capabilities, snapshot/history and warning state with provenance', async () => {
    const { router, sent, provider, req } = createHarness()
    const permissions = ['workbench.read', 'monitor.read', 'warning.ack', 'warning.manage']

    const capabilities = router.resolve('GET', '/api/workbench/telemetry/capabilities')
    await capabilities.handler(req(permissions), {}, new URL('http://local/api/workbench/telemetry/capabilities'), {})
    expect(sent.at(-1)).toMatchObject({ statusCode: 200, payload: { providers: expect.any(Array) } })

    const snapshot = router.resolve('GET', '/api/workbench/telemetry/snapshot')
    await snapshot.handler(req(permissions), {}, new URL('http://local/api/workbench/telemetry/snapshot?sourceType=simulation'), {})
    expect(provider.readSnapshot).toHaveBeenCalledOnce()
    expect(sent.at(-1)).toMatchObject({
      statusCode: 200,
      payload: { sourceType: 'simulation', quality: 'degraded', warnings: expect.any(Array), limitations: expect.any(Array) }
    })
    expect(sent.at(-1).payload.warnings[0].candidateNodes[0]).toMatchObject({
      caseIds: ['28'],
      caseSummaries: [{ id: '28', accidentName: '压力异常事故', accidentType: '泄漏' }]
    })

    const history = router.resolve('GET', '/api/workbench/telemetry/history')
    await history.handler(req(permissions), {}, new URL('http://local/api/workbench/telemetry/history'), {})
    expect(sent.at(-1)).toMatchObject({ statusCode: 200, payload: { items: expect.arrayContaining([expect.objectContaining({ sourceType: 'simulation' })]) } })

    const warnings = router.resolve('GET', '/api/workbench/warnings')
    await warnings.handler(req(permissions), {}, new URL('http://local/api/workbench/warnings'), {})
    expect(sent.at(-1)).toMatchObject({ statusCode: 200, payload: { events: expect.arrayContaining([expect.objectContaining({ state: 'active', severity: 'alarm' })]) } })
    expect(sent.at(-1).payload.events[0].candidateNodes[0].caseIds).toEqual(['28'])
  })

  it('protects acknowledgment and records an auditable action', async () => {
    const { router, sent, req } = createHarness()
    const snapshot = router.resolve('GET', '/api/workbench/telemetry/snapshot')
    await snapshot.handler(req(['workbench.read', 'monitor.read', 'warning.ack', 'warning.manage']), {}, new URL('http://local/api/workbench/telemetry/snapshot'), {})
    const eventId = sent.at(-1).payload.warnings[0].id

    const ack = router.resolve('POST', `/api/workbench/warnings/${eventId}/ack`)
    await ack.handler(req(['workbench.read']), {}, null, { id: String(eventId) })
    expect(sent.at(-1)).toMatchObject({ statusCode: 403 })

    await ack.handler(req(['workbench.read', 'warning.ack'], { note: '已通知现场巡检' }), {}, null, { id: String(eventId) })
    expect(sent.at(-1)).toMatchObject({ statusCode: 200, payload: { event: { acknowledgedBy: 'operator-1' } } })

    const action = router.resolve('POST', `/api/workbench/warnings/${eventId}/actions`)
    await action.handler(req(['workbench.read', 'warning.manage'], { type: 'inspection', note: '复核压力变送器' }), {}, null, { id: String(eventId) })
    expect(sent.at(-1)).toMatchObject({ statusCode: 201, payload: { action: { actionType: 'inspection', actorId: 'operator-1' } } })
  })
})
