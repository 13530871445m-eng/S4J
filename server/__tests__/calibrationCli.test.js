import { describe, expect, it, vi } from 'vitest'

describe('fallback calibration CLI', () => {
  it('returns exit code 1 and preserves the real failing baseline when fallback is unqualified', async () => {
    const { runCalibrationCli } = await import('../../scripts/calibrate-workbench-fallback.mjs')
    const output = []
    const loadEvaluation = vi.fn(() => ({
      generatedAt: '2026-07-13T14:00:00.000Z',
      algorithmVersion: 'local-fallback-0.1.0',
      baseline: { riskAgreement: 0, topFactorOverlap: 0.02 },
      fixtureCaseCount: 50,
      skipped: [],
      evaluatedCases: Array.from({ length: 50 }, (_, index) => ({
        id: String(index + 1),
        reference: { riskLevel: 'high', topFactors: ['A'] },
        fallback: {
          accidentId: String(index + 1),
          riskLevel: 'low',
          topFactors: index === 0 ? ['A'] : ['X'],
          evidence: [{ sourceField: '事故类型' }],
          traceNodes: [{ id: `n-${index + 1}` }]
        }
      }))
    }))

    const exitCode = await runCalibrationCli([], {
      loadEvaluation,
      stdout: (text) => output.push(text),
      stderr: (text) => output.push(text)
    })

    const result = JSON.parse(output.join(''))
    expect(exitCode).toBe(1)
    expect(result).toMatchObject({
      status: 'unqualified',
      qualified: false,
      riskAgreement: 0,
      topFactorOverlap: 0.02,
      evidenceCompleteness: 1
    })
  })
})
