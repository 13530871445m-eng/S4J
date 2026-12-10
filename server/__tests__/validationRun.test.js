import { describe, expect, it } from 'vitest'

import { canonicalJson, sha256Text } from '../validation/freeze.js'
import { buildValidationReport } from '../validation/report.js'
import { DEFAULT_VALIDATION_THRESHOLDS, runInternalValidation } from '../validation/runValidation.js'

const DATASET_SIGNATURE = 'dataset-v1'
const ALGORITHM_VERSION = 'algorithm-v1'
const FEATURE_SCHEMA_VERSION = 'features-v1'
const NODE_TYPES = ['direct_cause', 'condition', 'management_cause', 'organization_cause', 'external_cause', 'external_cause']

function makeCase(index) {
  const caseId = `case-${index}`
  const rawCase = { 事故名称: `事故 ${index}`, 事故类型: index % 2 ? '爆炸' : '泄漏' }
  const nodes = NODE_TYPES.map((nodeType, offset) => {
    const levelId = offset + 1
    const field = `原因${levelId}`
    const label = `${field}-案例${index}`
    rawCase[field] = label
    return {
      id: `n${levelId}`,
      nodeType,
      levelId,
      label,
      reason: '冻结金标准节点',
      evidence: [{ sourceField: field, quote: label }]
    }
  })
  return {
    caseRecord: {
      caseId,
      accidentId: caseId,
      difficulty: index % 5 === 0 ? 'difficult' : 'regular',
      partition: index <= 40 ? 'calibration' : 'test',
      selectionOrder: index,
      rawCase,
      candidateIds: [`relevant-${index}`, `negative-${index}`]
    },
    retrieval: {
      caseId,
      partition: index <= 40 ? 'calibration' : 'test',
      sourceRound: 'a',
      informationSufficient: true,
      insufficiencyReason: '',
      judgments: [
        { candidateId: `relevant-${index}`, grade: 3, reason: '高度相关', evidence: [{ sourceField: '事故类型', quote: rawCase.事故类型 }] },
        { candidateId: `negative-${index}`, grade: 0, reason: '设备和类型均不相关', evidence: [] }
      ]
    },
    trace: {
      caseId,
      partition: index <= 40 ? 'calibration' : 'test',
      sourceRound: 'a',
      informationSufficient: true,
      insufficiencyReason: '',
      nodes,
      edges: []
    },
    retrievalArtifact: { caseId, ranking: [`relevant-${index}`, `negative-${index}`] },
    traceArtifact: { caseId, predicted: { nodes: structuredClone(nodes), edges: [] } }
  }
}

function makeFixture() {
  const rows = Array.from({ length: 120 }, (_, index) => makeCase(index + 1))
  const manifestBase = {
    schemaVersion: 1,
    projectId: 'project-1',
    projectVersion: 1,
    datasetSignature: DATASET_SIGNATURE,
    algorithmVersion: ALGORITHM_VERSION,
    featureSchemaVersion: FEATURE_SCHEMA_VERSION,
    handbookHash: 'handbook-hash',
    seed: 20260713,
    caseCount: 120,
    partitionCounts: { calibration: 40, test: 80 },
    reviewCount: 24,
    requiredReviewCount: 24,
    annotationRoundHashes: { a: 'round-a', b: 'round-b' },
    thresholds: structuredClone(DEFAULT_VALIDATION_THRESHOLDS),
    files: {},
    createdAt: '2026-07-13T12:00:00.000Z'
  }
  const manifest = { ...manifestBase, snapshotHash: sha256Text(canonicalJson(manifestBase)) }
  return {
    snapshot: {
      manifest,
      files: {
        'cases.jsonl': rows.map((item) => item.caseRecord),
        'retrieval-judgments.jsonl': rows.map((item) => item.retrieval),
        'trace-annotations.jsonl': rows.map((item) => item.trace),
        'review-decisions.jsonl': Array.from({ length: 24 }, (_, index) => ({ caseId: `case-${index + 1}` }))
      }
    },
    algorithmArtifacts: {
      snapshotHash: manifest.snapshotHash,
      datasetSignature: DATASET_SIGNATURE,
      algorithmVersion: ALGORITHM_VERSION,
      featureSchemaVersion: FEATURE_SCHEMA_VERSION,
      retrieval: rows.map((item) => item.retrievalArtifact),
      trace: rows.map((item) => item.traceArtifact)
    }
  }
}

function recomputeManifestHash(snapshot) {
  const { snapshotHash: _ignored, ...base } = snapshot.manifest
  snapshot.manifest.snapshotHash = sha256Text(canonicalJson(base))
}

describe('internal retrieval and trace validation run', () => {
  it('passes a known-answer sealed test fixture and emits deterministic 1,000-bootstrap intervals', () => {
    const fixture = makeFixture()
    const first = runInternalValidation(fixture)
    const second = runInternalValidation(fixture)

    expect(first).toMatchObject({ exitCode: 0, validationStatus: 'internally-validated' })
    expect(first.metrics.retrieval.test.overall).toMatchObject({
      recallAt10: { mean: 1 }, ndcgAt10: { mean: 1 }, mrr: { mean: 1 }
    })
    expect(first.metrics.trace.test.overall).toMatchObject({
      nodePrecision: { value: 1 }, nodeRecall: { value: 1 }, nodeF1: { value: 1 },
      levelMacroF1: { value: 1 }, evidenceSupportRate: { value: 1 }, unsupportedNodeRate: { value: 0 }
    })
    expect(first.confidenceIntervals.retrieval.recallAt10).toMatchObject({ iterations: 1000, lower: 1, upper: 1 })
    expect(first.confidenceIntervals).toEqual(second.confidenceIntervals)
    expect(first.metrics.retrieval.test.byAccidentType).toHaveProperty('爆炸')
    expect(first.metrics.trace.test.byDifficulty).toHaveProperty('difficult')
  })

  it('fails retrieval gates when the relevant case is outside the first ten results', () => {
    const fixture = makeFixture()
    fixture.algorithmArtifacts.retrieval = fixture.algorithmArtifacts.retrieval.map((item, index) => ({
      ...item,
      ranking: [...Array.from({ length: 11 }, (_, rank) => `noise-${index}-${rank}`), `relevant-${index + 1}`]
    }))
    const result = runInternalValidation({ ...fixture, bootstrapIterations: 40 })

    expect(result.exitCode).toBe(1)
    expect(result.validationStatus).toBe('research')
    expect(result.failures.map((item) => item.code)).toEqual(expect.arrayContaining([
      'RETRIEVAL_RECALL_AT_10', 'RETRIEVAL_NDCG_AT_10', 'RETRIEVAL_MRR'
    ]))
  })

  it('fails trace gates for missing predicted causes', () => {
    const fixture = makeFixture()
    fixture.algorithmArtifacts.trace = fixture.algorithmArtifacts.trace.map((item) => ({ ...item, predicted: { nodes: [], edges: [] } }))
    const result = runInternalValidation({ ...fixture, bootstrapIterations: 40 })

    expect(result.exitCode).toBe(1)
    expect(result.failures.map((item) => item.code)).toEqual(expect.arrayContaining([
      'TRACE_NODE_PRECISION', 'TRACE_NODE_RECALL', 'TRACE_NODE_F1', 'TRACE_LEVEL_MACRO_F1'
    ]))
  })

  it('fails evidence support and unsupported-node gates when predictions cannot return to source text', () => {
    const fixture = makeFixture()
    fixture.algorithmArtifacts.trace = fixture.algorithmArtifacts.trace.map((item) => ({
      ...item,
      predicted: {
        ...item.predicted,
        nodes: item.predicted.nodes.map((node) => ({ ...node, evidence: [{ sourceField: '不存在字段', quote: node.label }] }))
      }
    }))
    const result = runInternalValidation({ ...fixture, bootstrapIterations: 40 })

    expect(result.exitCode).toBe(1)
    expect(result.failures.map((item) => item.code)).toEqual(expect.arrayContaining([
      'TRACE_EVIDENCE_SUPPORT_RATE', 'TRACE_UNSUPPORTED_NODE_RATE'
    ]))
  })

  it('fails before metrics when review coverage, snapshot hash, or versions do not match', () => {
    const reviewFixture = makeFixture()
    reviewFixture.snapshot.manifest.reviewCount = 23
    recomputeManifestHash(reviewFixture.snapshot)
    reviewFixture.algorithmArtifacts.snapshotHash = reviewFixture.snapshot.manifest.snapshotHash
    expect(runInternalValidation({ ...reviewFixture, bootstrapIterations: 10 }).failures.map((item) => item.code))
      .toContain('REVIEW_COVERAGE')

    const hashFixture = makeFixture()
    hashFixture.snapshot.manifest.snapshotHash = 'tampered'
    expect(runInternalValidation({ ...hashFixture, bootstrapIterations: 10 }).failures.map((item) => item.code))
      .toContain('SNAPSHOT_HASH_MISMATCH')

    const versionFixture = makeFixture()
    versionFixture.algorithmArtifacts.algorithmVersion = 'different-version'
    expect(runInternalValidation({ ...versionFixture, bootstrapIterations: 10 }).failures.map((item) => item.code))
      .toContain('ALGORITHM_VERSION_MISMATCH')
  })

  it('refuses post-freeze threshold changes', () => {
    const fixture = makeFixture()
    const result = runInternalValidation({
      ...fixture,
      thresholds: { ...DEFAULT_VALIDATION_THRESHOLDS, retrieval: { ...DEFAULT_VALIDATION_THRESHOLDS.retrieval, recallAt10: 0.1 } },
      bootstrapIterations: 10
    })
    expect(result.exitCode).toBe(1)
    expect(result.failures.map((item) => item.code)).toContain('THRESHOLD_MISMATCH')
  })

  it('builds JSON and Markdown reports with gates, limitations, hashes, and internal-only status', () => {
    const result = runInternalValidation({ ...makeFixture(), bootstrapIterations: 20 })
    const report = buildValidationReport(result)

    expect(report.json).toContain(DATASET_SIGNATURE)
    expect(report.markdown).toContain('内部验证报告')
    expect(report.markdown).toContain('AI 双轮标注可能存在共同偏差')
    expect(report.markdown).toContain('单一用户复核')
    expect(report.markdown).toContain('事故来源网址缺失')
    expect(report.markdown).toContain('行业覆盖不足')
    expect(report.markdown).toContain('internally-validated')
    expect(report.markdown).not.toMatch(/\bqualified\b/)
    expect(report.fileHash).toMatch(/^[a-f0-9]{64}$/)
  })
})
