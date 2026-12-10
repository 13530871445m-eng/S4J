import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const calibrationUrl = new URL('../services/workbench/calibration.js', import.meta.url)

function cases({ mismatch = false } = {}) {
  return Array.from({ length: 50 }, (_, index) => ({
    id: String(index + 1),
    reference: { riskLevel: '高', topFactors: ['A', 'B', 'C'] },
    fallback: {
      accidentId: String(index + 1),
      riskLevel: mismatch ? '低' : '高',
      topFactors: mismatch ? ['X', 'Y', 'Z'] : ['A', 'B', 'C'],
      evidence: [{ sourceField: '事故类型', text: '爆炸' }],
      traceNodes: [{ id: `event-${index + 1}` }]
    }
  }))
}

describe('workbench fallback calibration', () => {
  it('applies the 50-case risk, factor-overlap, and evidence-completeness gates', async () => {
    expect(existsSync(fileURLToPath(calibrationUrl))).toBe(true)
    if (!existsSync(fileURLToPath(calibrationUrl))) return
    const { evaluateWorkbenchCalibration } = await import(calibrationUrl.href)
    const passing = evaluateWorkbenchCalibration(cases())
    const failing = evaluateWorkbenchCalibration(cases({ mismatch: true }))

    expect(passing).toMatchObject({ qualified: true, caseCount: 50, riskAgreement: 1, topFactorOverlap: 1, evidenceCompleteness: 1 })
    expect(passing).not.toHaveProperty('confidenceMae')
    expect(failing.qualified).toBe(false)
    expect(failing.failures).toEqual(expect.arrayContaining(['riskAgreement', 'topFactorOverlap']))
  })

  it('never qualifies a fixture with fewer than 50 cases', async () => {
    expect(existsSync(fileURLToPath(calibrationUrl))).toBe(true)
    if (!existsSync(fileURLToPath(calibrationUrl))) return
    const { evaluateWorkbenchCalibration } = await import(calibrationUrl.href)
    expect(evaluateWorkbenchCalibration(cases().slice(0, 49))).toMatchObject({ qualified: false, caseCount: 49 })
  })

  it('cannot pass null or non-finite evidence metrics', async () => {
    const { evaluateWorkbenchCalibration } = await import(calibrationUrl.href)
    const incomplete = cases().map((item) => ({
      ...item,
      fallback: { ...item.fallback, evidence: null, traceNodes: null }
    }))
    const result = evaluateWorkbenchCalibration(incomplete)

    expect(result.qualified).toBe(false)
    expect(Number.isFinite(result.evidenceCompleteness)).toBe(true)
    expect(result.failures).toContain('evidenceCompleteness')
    expect(result.failureDetails).toEqual(expect.arrayContaining([
      expect.objectContaining({ metric: 'evidenceCompleteness' })
    ]))
  })
})
