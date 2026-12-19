import { describe, expect, it } from 'vitest'
import { Router } from '../routes/router.js'
import registerRiskPoints from '../routes/riskPoints.js'

function createHarness() {
  const points = new Map()
  const responses = []
  const audits = []
  const router = new Router()
  registerRiskPoints(router, {
    sendJson: (_res, statusCode, payload) => responses.push({ statusCode, payload }),
    readJsonBody: async (req) => req.body || {},
    getAllRiskPoints: () => [...points.values()],
    saveRiskPoint: (point) => {
      points.set(point.id, point)
      return point
    },
    deleteRiskPoint: (id) => points.delete(id),
    clearWorkspaceData: () => points.clear(),
    audit: { write: (entry) => audits.push(entry) }
  })
  return { router, responses, audits, points }
}

async function invoke(router, method, pathname, body = {}) {
  const url = new URL(`http://localhost${pathname}`)
  const match = router.resolve(method, url.pathname)
  expect(match).not.toBeNull()
  await match.handler({ body, headers: {}, auth: { user: { id: 'u1', username: 'analyst' } } }, {}, url, match.params)
}

describe('risk point routes', () => {
  it('saves, updates and deletes a risk point with audit records', async () => {
    const { router, responses, audits, points } = createHarness()
    await invoke(router, 'POST', '/api/risk-points', { id: 'R-1', name: '反应釜超温' })
    expect(responses.at(-1).statusCode).toBe(201)
    expect(points.get('R-1').name).toBe('反应釜超温')

    await invoke(router, 'PUT', '/api/risk-points/R-1', { name: '反应釜超温联锁' })
    expect(points.get('R-1').name).toBe('反应釜超温联锁')

    await invoke(router, 'DELETE', '/api/risk-points/R-1')
    expect(points.has('R-1')).toBe(false)
    expect(audits.map((entry) => entry.action)).toEqual([
      'risk_point.save',
      'risk_point.save',
      'risk_point.delete'
    ])
  })

  it('rejects path-like risk point ids', async () => {
    const { router, responses } = createHarness()
    await invoke(router, 'POST', '/api/risk-points', { id: '../secret', name: '非法' })
    expect(responses.at(-1).statusCode).toBe(400)
  })
})
