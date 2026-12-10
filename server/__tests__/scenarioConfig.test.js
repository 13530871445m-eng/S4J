import { describe, expect, it } from 'vitest'

import { SECONDARY_CAUSES } from '../../shared/config/accimapLevels.js'
import {
  ACCIDENT_TYPE_DEFINITIONS,
  SCENARIO_ANALYSIS_CONFIG
} from '../../shared/config/scenarioAnalysisConfig.js'
import {
  DEMO_SCENARIO_CATALOG,
  getDemoScenarioById
} from '../../shared/config/demoScenarioCatalog.js'
import {
  SAFETY_BARRIER_CATALOG,
  getBarrierById
} from '../../shared/config/safetyBarrierCatalog.js'

describe('scenario analysis configuration contracts', () => {
  it('exposes the exact immutable analysis configuration and accident definitions', () => {
    expect(SCENARIO_ANALYSIS_CONFIG).toEqual({
      maxQuestions: 5,
      completeThreshold: 0.70,
      fallbackThreshold: 0.45,
      nodeDisplayThreshold: 0.50,
      fallbackNodeDisplayThreshold: 0.38,
      warningUpdateMinIntervalMs: 900,
      maxCandidateChains: 3,
      cacheMaxEntries: 100,
      cacheTtlMs: 600000,
      maxWarningEvaluations: 12,
      // v1.2（B5）：干预风险指数衰减系数 λ
      interventionDecayLambda: 1.5,
      // v1.2（C4）：版本号从 VERSION_REGISTRY 取（值仍为 'scenario-analysis-1.0.0'）
      algorithmVersion: 'scenario-analysis-1.0.0'
    })
    expect(Object.isFrozen(SCENARIO_ANALYSIS_CONFIG)).toBe(true)
    expect(ACCIDENT_TYPE_DEFINITIONS.map((item) => item.id)).toEqual([
      'dust_explosion', 'explosion', 'poisoning_asphyxiation', 'fire',
      'leak', 'mechanical_injury', 'collapse', 'other'
    ])
  })

  it('provides three timed demo scenarios with a normal first keyframe and the required contexts', () => {
    const expectations = [
      ['reactor-overpressure', 8000, 'warning', ['反应器', '反应控制', '爆炸']],
      ['tank-leak-fire', 7000, 'warning', ['储存容器', '储运作业', '泄漏']],
      ['confined-space-poisoning', 6000, 'critical', ['受限空间', '检维修', '中毒窒息']]
    ]

    expect(Object.isFrozen(DEMO_SCENARIO_CATALOG)).toBe(true)
    expect(DEMO_SCENARIO_CATALOG).toHaveLength(3)
    for (const [id, firstAbnormalAt, status, context] of expectations) {
      const scenario = getDemoScenarioById(id)
      expect(scenario).toBe(DEMO_SCENARIO_CATALOG.find((item) => item.id === id))
      expect(scenario.durationMs).toBe(12000)
      expect(scenario.context).toEqual({
        equipment: context[0], operation: context[1], potentialAccidentTypes: [context[2]]
      })
      expect(scenario.sensorKeyframes[0].atMs).toBe(0)
      expect(scenario.sensorKeyframes[0].sensors.every((sensor) => sensor.status === 'normal')).toBe(true)
      expect(scenario.sensorKeyframes.find((frame) => frame.atMs === firstAbnormalAt).sensors
        .some((sensor) => sensor.status === status)).toBe(true)
      for (const frame of scenario.sensorKeyframes) {
        for (const sensor of frame.sensors) {
          expect(sensor).toMatchObject({ sensorId: expect.any(String), type: expect.any(String), unit: expect.any(String) })
          expect(typeof sensor.value).toBe('number')
          expect(['normal', 'warning', 'critical']).toContain(sensor.status)
        }
      }
    }
  })

  it('provides only the nine stateless barrier definitions backed by secondary causes', () => {
    const permittedCauseNums = new Set(SECONDARY_CAUSES.map((cause) => cause.num))
    expect(SAFETY_BARRIER_CATALOG.map((item) => item.id)).toEqual([
      'alarm', 'interlock', 'ventilation', 'workPermit', 'gasDetection',
      'emergencyShutdown', 'fireProtection', 'ppe', 'emergencyResponse'
    ])
    expect(Object.isFrozen(SAFETY_BARRIER_CATALOG)).toBe(true)
    expect(getBarrierById('alarm')).toBe(SAFETY_BARRIER_CATALOG[0])
    expect(getBarrierById('missing')).toBeUndefined()
    for (const barrier of SAFETY_BARRIER_CATALOG) {
      expect(barrier.name).toMatch(/[\u4e00-\u9fff]/)
      expect(barrier.description).toMatch(/[\u4e00-\u9fff]/)
      expect(barrier.weight).toBeGreaterThan(0)
      expect(barrier.coveredAccidentTypes.length).toBeGreaterThan(0)
      expect(barrier.protectedCauseNums.length).toBeGreaterThan(0)
      expect(barrier.protectedCauseNums.every((num) => Number.isInteger(num) && permittedCauseNums.has(num))).toBe(true)
      expect('state' in barrier || 'status' in barrier || 'default' in barrier).toBe(false)
    }
  })
})
