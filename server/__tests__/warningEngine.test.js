import { describe, expect, it } from 'vitest'
import { evaluateWarningEvents } from '../services/workbench/warningEngine.js'

function snapshotAt(status, value, quality = 'good') {
  return {
    providerId: 'replay-provider',
    sourceType: 'replay',
    timestamp: '2026-07-15T00:00:00.000Z',
    quality,
    signals: [{
      id: 'pressure',
      name: '关键设备压力',
      value,
      unit: 'MPa',
      threshold: 1.8,
      status,
      quality: quality === 'good' ? 'good' : 'invalid',
      candidateNodes: [{ id: 'accimap:29', label: '设备故障', accimapLevel: 1, mappingMethod: 'telemetry-signal' }]
    }]
  }
}

describe('warning engine', () => {
  it('attaches stable historical accident references to candidate causes', () => {
    const accidents = [
      { id: 91, 事故名称: '装置故障事故', 事故类型: '火灾', accimapCauses: [29] },
      { id: 28, 事故名称: '压力异常事故', 事故类型: '泄漏', accimapCauses: [29] },
      { id: 7, 事故名称: '无关事故', 事故类型: '中毒', accimapCauses: [30] }
    ]
    const result = evaluateWarningEvents(snapshotAt('alarm', 2.21), { accidents, now: 2000 })
    const node = result.events[0].candidateNodes.find((item) => item.id === 'accimap:29')

    expect(node).toMatchObject({ caseIds: ['28', '91'] })
    expect(node.caseSummaries).toEqual([
      { id: '28', accidentName: '压力异常事故', accidentType: '泄漏' },
      { id: '91', accidentName: '装置故障事故', accidentType: '火灾' }
    ])
  })

  it('keeps the reference list empty when no historical accident matches', () => {
    const result = evaluateWarningEvents(snapshotAt('alarm', 2.21), {
      accidents: [{ id: 7, 事故名称: '无关事故', 事故类型: '中毒', accimapCauses: [30] }],
      now: 2000
    })
    const node = result.events[0].candidateNodes.find((item) => item.id === 'accimap:29')

    expect(node).toMatchObject({ caseIds: [], caseSummaries: [] })
  })

  it('merges repeated warning snapshots, upgrades severity and recovers', () => {
    const first = evaluateWarningEvents(snapshotAt('warning', 1.86), { previousEvents: [], now: 1000 })
    const second = evaluateWarningEvents(snapshotAt('alarm', 2.21), { previousEvents: first.events, now: 2000 })
    const third = evaluateWarningEvents(snapshotAt('normal', 1.2), { previousEvents: second.events, now: 3000 })

    expect(first.events).toHaveLength(1)
    expect(first.events[0].candidateNodes).toEqual(expect.arrayContaining([expect.objectContaining({ label: '设备故障' })]))
    expect(second.events).toHaveLength(1)
    expect(second.events[0].severity).toBe('alarm')
    expect(second.transitions).toContainEqual(expect.objectContaining({ type: 'escalated' }))
    expect(third.events).toHaveLength(1)
    expect(third.events[0].state).toBe('recovered')
    expect(third.transitions).toContainEqual(expect.objectContaining({ type: 'recovered' }))
  })

  it('recovers stale stored event keys instead of leaving orphan warning rows', () => {
    const previous = evaluateWarningEvents(snapshotAt('alarm', 2.21), { previousEvents: [], now: 1000 }).events[0]
    const stale = { ...previous, eventKey: 'legacy-orphan-key' }
    const recovered = evaluateWarningEvents(snapshotAt('normal', 1.2), { previousEvents: [stale], now: 2000 })
    expect(recovered.events.some((event) => event.eventKey === 'legacy-orphan-key' && event.state === 'recovered')).toBe(true)
  })

  it('emits a data-quality event for stale or invalid snapshots', () => {
    const result = evaluateWarningEvents(snapshotAt('unknown', 0, 'stale'), { previousEvents: [], now: 4000 })

    expect(result.events).toHaveLength(1)
    expect(result.events[0]).toMatchObject({ severity: 'data-quality', ruleId: 'data-quality', state: 'active' })
  })
})
