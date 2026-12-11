import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

import { runSafetyHarness } from '../services/workbench/safetyHarness.js'

const accident = {
  id: 28,
  事故名称: '反应釜超压',
  事故类型: '爆炸',
  直接原因: '安全阀失效',
  间接原因: '隐患排查不到位'
}

describe('process safety harness', () => {
  it('exposes a stable npm command', () => {
    const packageJson = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
    expect(packageJson.scripts['harness:safety']).toBe('node scripts/run-safety-harness.mjs')
  })

  it('keeps occurrence risk closed and marks accuracy tasks not evaluable without judgments', async () => {
    const report = await runSafetyHarness({
      accidents: [accident],
      sampleLimit: 1,
      buildBaseBundle: async () => ({ accident: { id: '28' }, analysis: {} }),
      buildDeepVerifiedBundle: async (base) => base
    })

    expect(report.domain).toBe('process-safety')
    expect(report.exitCode).toBe(0)
    expect(report.tasks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'occurrence-risk.gate', status: 'passed', value: 'disabled' }),
      expect.objectContaining({ id: 'consequence.unweighted-share', status: 'passed' }),
      expect.objectContaining({ id: 'latency.base-bundle', status: 'passed', unit: 'ms' }),
      expect.objectContaining({ id: 'latency.deep-verification', status: 'passed', semanticRetrieval: false }),
      expect.objectContaining({ id: 'retrieval.semantic', status: 'not-evaluable' }),
      expect.objectContaining({ id: 'retrieval.recall-at-10', status: 'not-evaluable' }),
      expect.objectContaining({ id: 'retrieval.ndcg-at-10', status: 'not-evaluable' }),
      expect.objectContaining({ id: 'retrieval.mrr', status: 'not-evaluable' }),
      expect.objectContaining({ id: 'trace.node-f1', status: 'not-evaluable' })
    ]))
  })

  it('fails retrieval recall when labeled rankings miss the threshold', async () => {
    const report = await runSafetyHarness({
      accidents: [],
      sampleLimit: 0,
      retrievalCases: [{
        caseId: 'case-1',
        ranking: ['other'],
        judgments: [{ candidateId: 'relevant', grade: 3 }]
      }]
    })
    const recall = report.tasks.find((item) => item.id === 'retrieval.recall-at-10')
    expect(recall).toMatchObject({ status: 'failed', value: 0, threshold: 0.8 })
    expect(report.exitCode).toBe(1)
  })

  it('does not pass a python service into the base bundle timing', async () => {
    const buildBaseBundle = vi.fn(async () => ({ accident: { id: '28' } }))
    const runPythonService = vi.fn()
    await runSafetyHarness({
      accidents: [accident],
      sampleLimit: 1,
      buildBaseBundle,
      buildDeepVerifiedBundle: async (base) => base,
      runPythonService
    })
    expect(buildBaseBundle.mock.calls[0][1].runPythonService).toBeUndefined()
    expect(runPythonService).not.toHaveBeenCalled()
  })
})
