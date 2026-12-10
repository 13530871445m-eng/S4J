import { describe, expect, it } from 'vitest'
import {
  computeAccimapBnInference,
  computeAccimapHeuristicPosterior
} from '../services/accimapInference.js'

const makeAccident = (id, overrides = {}) => ({
  id,
  事故名称: `事故-${id}`,
  事故类型: '爆炸',
  直接原因: '设备故障',
  间接原因: '管理缺失',
  工艺设备: '反应釜',
  单元操作: '加热',
  工艺操作: '升温',
  运营阶段: '生产',
  行业: '精细化工',
  省份: '江苏',
  伤亡人数: 0,
  死亡人数: 1,
  受伤人数: 2,
  经济损失: '100',
  accimapCauseRecords: [
    { num: 11, levelId: 4, label: '安全责任与管理落实差', confidence: 0.8, source: 'manual' },
    { num: 19, levelId: 3, label: '内部监督与风险控制差距', confidence: 0.7, source: 'manual' },
    { num: 24, levelId: 2, label: '违规操作', confidence: 0.75, source: 'manual' },
    { num: 29, levelId: 1, label: '设备故障', confidence: 0.9, source: 'manual' }
  ],
  ...overrides
})

describe('AcciMap 重命名兼容性', () => {
  it('computeAccimapBnInference 与 computeAccimapHeuristicPosterior 是同一函数引用', () => {
    expect(computeAccimapBnInference).toBe(computeAccimapHeuristicPosterior)
  })

  it('两者对相同输入应返回相同的事故概率', () => {
    const accident = makeAccident(1)
    const allAccidents = [accident, makeAccident(2, { 事故类型: '火灾' })]

    const fromAlias = computeAccimapBnInference({ accident, allAccidents })
    const fromCanonical = computeAccimapHeuristicPosterior({ accident, allAccidents })

    expect(fromAlias.accidentProbability).toBe(fromCanonical.accidentProbability)
    expect(fromAlias.accidentId).toBe(fromCanonical.accidentId)
  })

  it('两者返回的 nodePosteriors 长度与排序一致', () => {
    const accident = makeAccident(1)
    const allAccidents = [accident, makeAccident(2)]

    const fromAlias = computeAccimapBnInference({ accident, allAccidents })
    const fromCanonical = computeAccimapHeuristicPosterior({ accident, allAccidents })

    expect(fromAlias.nodePosteriors).toHaveLength(fromCanonical.nodePosteriors.length)
    expect(fromAlias.nodePosteriors.map((n) => n.causeNum)).toEqual(
      fromCanonical.nodePosteriors.map((n) => n.causeNum)
    )
  })

  it('两者返回的 levelPosteriors 与 dominantPaths 一致', () => {
    const accident = makeAccident(1)
    const allAccidents = [accident, makeAccident(2), makeAccident(3)]

    const fromAlias = computeAccimapBnInference({ accident, allAccidents })
    const fromCanonical = computeAccimapHeuristicPosterior({ accident, allAccidents })

    expect(fromAlias.levelPosteriors).toEqual(fromCanonical.levelPosteriors)
    expect(fromAlias.dominantPaths).toEqual(fromCanonical.dominantPaths)
  })

  it('带 sensorEvidence 时两者仍返回相同结果', () => {
    const accident = makeAccident(1)
    const allAccidents = [accident, makeAccident(2)]
    const sensorEvidence = { temperature: 140, pressure: 2.5, gasLeak: true }

    const fromAlias = computeAccimapBnInference({ accident, allAccidents, sensorEvidence })
    const fromCanonical = computeAccimapHeuristicPosterior({ accident, allAccidents, sensorEvidence })

    expect(fromAlias.evidenceUsed).toEqual(fromCanonical.evidenceUsed)
    expect(fromAlias.accidentProbability).toBe(fromCanonical.accidentProbability)
  })

  it('别名仍保留 AcciMap 推断的核心契约（概率在 [0,1]、四层 posteriors、至少一条 dominantPath）', () => {
    const accident = makeAccident(1)
    const allAccidents = [accident, makeAccident(2)]

    const result = computeAccimapBnInference({ accident, allAccidents })

    expect(result.accidentProbability).toBeGreaterThanOrEqual(0)
    expect(result.accidentProbability).toBeLessThanOrEqual(1)
    expect(result.levelPosteriors.length).toBeGreaterThan(0)
    expect(result.dominantPaths.length).toBeGreaterThan(0)
    expect(result.nodePosteriors.length).toBeGreaterThan(0)
  })
})
