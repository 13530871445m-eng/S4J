import { describe, expect, it } from 'vitest'
import { buildBnEvidences } from '../reverseTraceService.js'
import { traceAccident } from '../services/workbench/traceEngine.js'

const accident = {
  id: 7,
  事故名称: '储罐阀门泄漏事故',
  事故类型: '泄漏',
  工艺设备: '储罐阀门',
  直接原因: '阀门密封失效',
  间接原因: '检维修制度执行不到位',
  accimapCauses: [29, 13]
}

const accidents = [
  accident,
  {
    id: 8,
    事故名称: '储罐垫片泄漏事故',
    事故类型: '泄漏',
    工艺设备: '储罐阀门',
    直接原因: '密封垫片老化',
    间接原因: '检维修制度执行不到位',
    accimapCauses: [29, 13]
  }
]

describe('workbench trace engine', () => {
  it('does not force the BN accident node to observed state', () => {
    expect(buildBnEvidences(accident)).toEqual({ C29: 1, C13: 1, L1: 1, L4: 1 })
    expect(buildBnEvidences(accident)).not.toHaveProperty('accident')
  })

  it('uses statistical association when no qualified CPD model exists', async () => {
    const result = await traceAccident(accident, {
      accidents,
      modelRegistry: { resolveForRelease: () => null },
      runPythonService: null
    })

    expect(result.status).toBe('research')
    expect(result.method).toBe('accimap-statistical')
    expect(result).not.toHaveProperty('occurrenceProbability')
    expect(result.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        label: '设备故障',
        accimapLevel: 1,
        evidenceRefs: ['case:7:直接原因']
      }),
      expect.objectContaining({
        label: '安全规程与隐患检测不足',
        accimapLevel: 4,
        evidenceRefs: ['case:7:间接原因']
      })
    ]))
    expect(result.nodes.every((node) => node.evidenceRefs.length > 0)).toBe(true)
    expect(result.graph.nodes.every((node) => node.evidenceRefs.length > 0)).toBe(true)
  })

  it('does not run a BN callback unless the model registry releases a qualified model', async () => {
    let calls = 0
    const result = await traceAccident(accident, {
      accidents,
      modelRegistry: { resolveForRelease: () => null },
      runBnRanking: async () => { calls += 1; return [] }
    })

    expect(calls).toBe(0)
    expect(result.method).toBe('accimap-statistical')
  })
})
