import { describe, expect, it } from 'vitest'
import { verifyAnswerEnvelope } from '../services/agent/citationVerifier.js'
import { computeTrustAssessment } from '../services/agent/trustAssessment.js'

function makeEvidenceIndex(entries = []) {
  return new Map(entries)
}

describe('citation verifier', () => {
  it('accepts a fact claim with a valid current-run evidence ref', () => {
    const evidence = makeEvidenceIndex([['case:28:直接原因', { text: '阀门失效' }]])
    const result = verifyAnswerEnvelope({
      answer: '阀门失效',
      claims: [{ id: 'c1', text: '阀门失效', kind: 'fact', evidenceRefs: ['case:28:直接原因'] }],
      limitations: [],
      advisory: false
    }, evidence)
    expect(result.valid).toBe(true)
    expect(result.invalidClaims).toEqual([])
    expect(result.coverage).toBe(1)
  })

  it('rejects a fact claim whose evidence ref is not in the current-run index', () => {
    const evidence = makeEvidenceIndex([['case:28:直接原因', { text: '阀门失效' }]])
    const result = verifyAnswerEnvelope({
      answer: '未知事实',
      claims: [{ id: 'c1', text: '未知事实', kind: 'fact', evidenceRefs: ['case:999:直接原因'] }],
      limitations: [],
      advisory: false
    }, evidence)
    expect(result.valid).toBe(false)
    expect(result.invalidClaims).toHaveLength(1)
    expect(result.coverage).toBe(0)
  })

  it('rejects a fact claim with no evidence refs', () => {
    const evidence = makeEvidenceIndex()
    const result = verifyAnswerEnvelope({
      answer: '无证据断言',
      claims: [{ id: 'c1', text: '无证据断言', kind: 'fact', evidenceRefs: [] }],
      limitations: [],
      advisory: false
    }, evidence)
    expect(result.valid).toBe(false)
    expect(result.invalidClaims).toHaveLength(1)
  })

  it('requires inferences to have both an evidence ref and non-empty method/model metadata', () => {
    const evidence = makeEvidenceIndex([['case:28:直接原因', { text: '阀门失效' }]])
    const ok = verifyAnswerEnvelope({
      answer: '推断结论',
      claims: [{
        id: 'c1', text: '推断结论', kind: 'inference',
        evidenceRefs: ['case:28:直接原因'], method: '贝叶斯网络', model: 'accimap-bn-v1'
      }],
      limitations: [], advisory: false
    }, evidence)
    expect(ok.valid).toBe(true)

    const bad = verifyAnswerEnvelope({
      answer: '推断结论',
      claims: [{
        id: 'c1', text: '推断结论', kind: 'inference',
        evidenceRefs: ['case:28:直接原因'], method: '', model: ''
      }],
      limitations: [], advisory: false
    }, evidence)
    expect(bad.valid).toBe(false)
    expect(bad.invalidClaims).toHaveLength(1)
  })

  it('marks recommendations as advisory and does not require evidence', () => {
    const evidence = makeEvidenceIndex()
    const result = verifyAnswerEnvelope({
      answer: '建议采取防御性维护',
      claims: [{ id: 'c1', text: '建议采取防御性维护', kind: 'recommendation', evidenceRefs: [] }],
      limitations: [],
      advisory: false
    }, evidence)
    expect(result.valid).toBe(true)
    expect(result.advisory).toBe(true)
  })

  it('reports partial coverage when some claims are invalid', () => {
    const evidence = makeEvidenceIndex([
      ['case:28:直接原因', { text: '阀门失效' }],
      ['case:28:事故名称', { text: '阀门泄漏事故' }]
    ])
    const result = verifyAnswerEnvelope({
      answer: '混合',
      claims: [
        { id: 'c1', text: '阀门失效', kind: 'fact', evidenceRefs: ['case:28:直接原因'] },
        { id: 'c2', text: '编造事实', kind: 'fact', evidenceRefs: ['case:999:不存在'] }
      ],
      limitations: [], advisory: false
    }, evidence)
    expect(result.valid).toBe(false)
    expect(result.coverage).toBeCloseTo(0.5, 5)
    expect(result.invalidClaims).toHaveLength(1)
  })
})

describe('trust assessment', () => {
  function makeInput(overrides = {}) {
    return {
      claims: [
        { kind: 'fact', evidenceRefs: ['case:28:直接原因'] },
        { kind: 'fact', evidenceRefs: ['case:28:事故名称'] }
      ],
      evidenceIndex: makeEvidenceIndex([
        ['case:28:直接原因', { text: '阀门失效' }],
        ['case:28:事故名称', { text: '阀门泄漏事故' }]
      ]),
      toolResults: [
        { status: 'success' },
        { status: 'success' }
      ],
      dataCompleteness: 0.9,
      modelReleaseStatus: 'qualified',
      ...overrides
    }
  }

  it('returns high trust only for 100% fact coverage, completeness >= 0.8, no failed tools, and qualified models', () => {
    const assessment = computeTrustAssessment(makeInput())
    expect(assessment.level).toBe('high')
    expect(assessment.evidenceCoverage).toBe(1)
    expect(assessment.toolReliability).toBe(1)
    expect(assessment.modelReleaseStatus).toBe('qualified')
  })

  it('downgrades to medium when fact coverage is partial', () => {
    const assessment = computeTrustAssessment(makeInput({
      claims: [
        { kind: 'fact', evidenceRefs: ['case:28:直接原因'] },
        { kind: 'fact', evidenceRefs: ['case:999:missing'] }
      ]
    }))
    expect(['medium', 'low']).toContain(assessment.level)
    expect(assessment.evidenceCoverage).toBeLessThan(1)
  })

  it('downgrades to low when tools have failed', () => {
    const assessment = computeTrustAssessment(makeInput({
      toolResults: [
        { status: 'success' },
        { status: 'unavailable' }
      ]
    }))
    expect(assessment.level).toBe('low')
    expect(assessment.toolReliability).toBeLessThan(1)
  })

  it('caps research models at medium even with perfect coverage', () => {
    const assessment = computeTrustAssessment(makeInput({
      modelReleaseStatus: 'research'
    }))
    expect(['medium', 'low']).toContain(assessment.level)
    expect(assessment.modelReleaseStatus).toBe('research')
  })

  it('returns low for disabled models regardless of coverage', () => {
    const assessment = computeTrustAssessment(makeInput({
      modelReleaseStatus: 'disabled'
    }))
    expect(assessment.level).toBe('low')
  })

  it('returns low when data completeness is below 0.5', () => {
    const assessment = computeTrustAssessment(makeInput({
      dataCompleteness: 0.3
    }))
    expect(assessment.level).toBe('low')
  })

  it('does not accept a provider-supplied level', () => {
    const assessment = computeTrustAssessment(makeInput({ level: 'high' }))
    // Should compute its own level, not echo the input
    expect(assessment.level).not.toBe(undefined)
    // With perfect input, it should be 'high' (computed, not copied)
    expect(assessment.level).toBe('high')
    // But if input says high and reality is bad, it should NOT be high
    const bad = computeTrustAssessment(makeInput({
      level: 'high',
      toolResults: [{ status: 'unavailable' }]
    }))
    expect(bad.level).toBe('low')
  })

  it('returns all required fields', () => {
    const assessment = computeTrustAssessment(makeInput())
    expect(assessment).toHaveProperty('evidenceCoverage')
    expect(assessment).toHaveProperty('dataCompleteness')
    expect(assessment).toHaveProperty('toolReliability')
    expect(assessment).toHaveProperty('modelReleaseStatus')
    expect(assessment).toHaveProperty('level')
  })
})
