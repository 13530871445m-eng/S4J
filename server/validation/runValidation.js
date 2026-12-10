import { createHash } from 'node:crypto'

import { canonicalJson, sha256Text } from './freeze.js'
import { meanReciprocalRank, ndcgAtK, recallAtK, summarizeRetrievalMetrics } from './metrics/retrieval.js'
import { summarizeTraceMetrics } from './metrics/trace.js'

export const DEFAULT_VALIDATION_THRESHOLDS = Object.freeze({
  retrieval: Object.freeze({ recallAt10: 0.8, ndcgAt10: 0.7, mrr: 0.7 }),
  trace: Object.freeze({
    nodePrecision: 0.8,
    nodeRecall: 0.7,
    nodeF1: 0.75,
    levelMacroF1: 0.75,
    evidenceSupportRate: 0.95,
    unsupportedNodeRateMax: 0.05
  })
})

function failure(code, message, details = {}) {
  return { code, message, ...details }
}

function finite(value) {
  return Number.isFinite(Number(value))
}

function seededRandom(seed) {
  let state = createHash('sha256').update(String(seed)).digest().readUInt32LE(0) || 0x6d2b79f5
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function quantile(sorted, probability) {
  if (sorted.length === 1) return sorted[0]
  const position = (sorted.length - 1) * probability
  const lower = Math.floor(position)
  const upper = Math.ceil(position)
  if (lower === upper) return sorted[lower]
  return sorted[lower] * (1 - (position - lower)) + sorted[upper] * (position - lower)
}

function bootstrapCases(cases, statistic, { iterations, seed }) {
  const estimate = Number(statistic(cases))
  if (!finite(estimate) || cases.length === 0) {
    return { status: 'not-evaluable', estimate: null, lower: null, upper: null, iterations, sampleSize: cases.length, confidenceLevel: 0.95 }
  }
  const random = seededRandom(seed)
  const distribution = []
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const sample = Array.from({ length: cases.length }, () => cases[Math.floor(random() * cases.length)])
    const value = Number(statistic(sample))
    if (finite(value)) distribution.push(value)
  }
  if (distribution.length !== iterations) {
    return { status: 'not-evaluable', estimate, lower: null, upper: null, iterations, sampleSize: cases.length, confidenceLevel: 0.95 }
  }
  distribution.sort((left, right) => left - right)
  return {
    status: 'evaluable',
    estimate,
    lower: quantile(distribution, 0.025),
    upper: quantile(distribution, 0.975),
    iterations,
    sampleSize: cases.length,
    confidenceLevel: 0.95
  }
}

function byCaseId(items) {
  const map = new Map()
  for (const item of Array.isArray(items) ? items : []) {
    const caseId = String(item?.caseId || '')
    if (!caseId || map.has(caseId)) return null
    map.set(caseId, item)
  }
  return map
}

function integrityFailures(snapshot, algorithmArtifacts, requestedThresholds) {
  const failures = []
  const manifest = snapshot?.manifest || {}
  const { snapshotHash, ...manifestBase } = manifest
  if (!snapshotHash || sha256Text(canonicalJson(manifestBase)) !== snapshotHash) {
    failures.push(failure('SNAPSHOT_HASH_MISMATCH', '冻结快照清单哈希不一致。'))
  }
  if (Number(manifest.caseCount) !== 120) failures.push(failure('CASE_COUNT', '冻结快照必须包含 120 条案例。', { value: manifest.caseCount }))
  if (Number(manifest.partitionCounts?.calibration) !== 40 || Number(manifest.partitionCounts?.test) !== 80) {
    failures.push(failure('PARTITION_COUNTS', '冻结快照必须严格分为 40 条校准集和 80 条封闭测试集。', { value: manifest.partitionCounts }))
  }
  const reviewFileCount = snapshot?.files?.['review-decisions.jsonl']?.length ?? 0
  if (Number(manifest.reviewCount) < 24 || reviewFileCount < 24 || Number(manifest.reviewCount) < Number(manifest.requiredReviewCount || 24)) {
    failures.push(failure('REVIEW_COVERAGE', '用户复核必须不少于 24 条并覆盖全部必审案例。', {
      manifestReviewCount: manifest.reviewCount,
      reviewFileCount,
      requiredReviewCount: manifest.requiredReviewCount
    }))
  }
  if (algorithmArtifacts?.snapshotHash !== snapshotHash) failures.push(failure('ARTIFACT_SNAPSHOT_MISMATCH', '算法工件未绑定当前冻结快照。'))
  if (algorithmArtifacts?.datasetSignature !== manifest.datasetSignature) failures.push(failure('DATASET_SIGNATURE_MISMATCH', '算法工件数据集签名不一致。'))
  if (algorithmArtifacts?.algorithmVersion !== manifest.algorithmVersion) failures.push(failure('ALGORITHM_VERSION_MISMATCH', '算法工件版本与冻结项目不一致。'))
  if (algorithmArtifacts?.featureSchemaVersion !== manifest.featureSchemaVersion) failures.push(failure('FEATURE_SCHEMA_VERSION_MISMATCH', '特征模式版本与冻结项目不一致。'))

  const frozenThresholds = manifest.thresholds || DEFAULT_VALIDATION_THRESHOLDS
  if (requestedThresholds && canonicalJson(requestedThresholds) !== canonicalJson(frozenThresholds)) {
    failures.push(failure('THRESHOLD_MISMATCH', '运行后不得修改冻结门槛。'))
  }
  return failures
}

function coverageFailure(caseRecords, retrievalGold, traceGold, retrievalArtifacts, traceArtifacts) {
  const expected = caseRecords.map((item) => String(item.caseId)).sort()
  const maps = [retrievalGold, traceGold, retrievalArtifacts, traceArtifacts].map(byCaseId)
  if (maps.some((map) => !map)) return failure('ARTIFACT_CASE_COVERAGE', '案例或算法工件包含空 ID 或重复 ID。')
  if (maps.some((map) => {
    const ids = [...map.keys()].sort()
    return ids.length !== expected.length || ids.some((id, index) => id !== expected[index])
  })) return failure('ARTIFACT_CASE_COVERAGE', '金标准和算法工件必须逐条覆盖同一组 120 条案例。')
  return null
}

function metricFailure(code, label, value, threshold, comparator = 'min') {
  const passes = finite(value) && (comparator === 'max' ? Number(value) <= threshold : Number(value) >= threshold)
  return passes ? null : failure(code, `${label} 未达到冻结门槛。`, { value: finite(value) ? Number(value) : null, threshold, comparator })
}

function buildRetrievalCases(caseRecords, goldById, artifactsById) {
  return caseRecords.map((item) => ({
    caseId: item.caseId,
    partition: item.partition,
    accidentType: item.rawCase?.事故类型 || '未分类',
    difficulty: item.difficulty,
    judgments: goldById.get(String(item.caseId))?.judgments || [],
    ranking: artifactsById.get(String(item.caseId))?.ranking || []
  }))
}

function buildTraceCases(caseRecords, goldById, artifactsById) {
  return caseRecords.map((item) => ({
    caseId: item.caseId,
    partition: item.partition,
    accidentType: item.rawCase?.事故类型 || '未分类',
    difficulty: item.difficulty,
    sourceFields: item.rawCase || {},
    reference: {
      nodes: goldById.get(String(item.caseId))?.nodes || [],
      edges: goldById.get(String(item.caseId))?.edges || []
    },
    predicted: artifactsById.get(String(item.caseId))?.predicted || { nodes: [], edges: [] }
  }))
}

function metricSets(cases, summarize) {
  const calibrationCases = cases.filter((item) => item.partition === 'calibration')
  const testCases = cases.filter((item) => item.partition === 'test')
  return {
    calibration: summarize(calibrationCases),
    test: summarize(testCases),
    all: summarize(cases),
    calibrationCases,
    testCases
  }
}

function buildIntervals(retrievalTest, traceTest, iterations, seed) {
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length
  const retrievalValues = {
    recallAt10: retrievalTest.map((item) => recallAtK(item.ranking, item.judgments, 10).value).filter(finite).map(Number),
    ndcgAt10: retrievalTest.map((item) => ndcgAtK(item.ranking, item.judgments, 10).value).filter(finite).map(Number),
    mrr: retrievalTest.map((item) => meanReciprocalRank([item]).mean).filter(finite).map(Number)
  }
  const traceCaseMetrics = traceTest.map((item) => summarizeTraceMetrics([item]).overall)
  const traceValues = Object.fromEntries([
    'nodePrecision', 'nodeRecall', 'nodeF1', 'levelMacroF1', 'evidenceSupportRate', 'unsupportedNodeRate'
  ].map((metric) => [metric, traceCaseMetrics.map((item) => item[metric].value).filter(finite).map(Number)]))
  return {
    retrieval: {
      recallAt10: bootstrapCases(retrievalValues.recallAt10, mean, { iterations, seed: `${seed}:retrieval:recall10` }),
      ndcgAt10: bootstrapCases(retrievalValues.ndcgAt10, mean, { iterations, seed: `${seed}:retrieval:ndcg10` }),
      mrr: bootstrapCases(retrievalValues.mrr, mean, { iterations, seed: `${seed}:retrieval:mrr` })
    },
    trace: {
      nodePrecision: bootstrapCases(traceValues.nodePrecision, mean, { iterations, seed: `${seed}:trace:precision` }),
      nodeRecall: bootstrapCases(traceValues.nodeRecall, mean, { iterations, seed: `${seed}:trace:recall` }),
      nodeF1: bootstrapCases(traceValues.nodeF1, mean, { iterations, seed: `${seed}:trace:f1` }),
      levelMacroF1: bootstrapCases(traceValues.levelMacroF1, mean, { iterations, seed: `${seed}:trace:level` }),
      evidenceSupportRate: bootstrapCases(traceValues.evidenceSupportRate, mean, { iterations, seed: `${seed}:trace:evidence` }),
      unsupportedNodeRate: bootstrapCases(traceValues.unsupportedNodeRate, mean, { iterations, seed: `${seed}:trace:unsupported` })
    }
  }
}

function failedExamples(retrievalCases, traceCases) {
  const retrieval = retrievalCases.flatMap((item) => {
    const recall = recallAtK(item.ranking, item.judgments, 10)
    const ndcg = ndcgAtK(item.ranking, item.judgments, 10)
    const mrr = meanReciprocalRank([item])
    if ((recall.value ?? 0) >= 1 && (ndcg.value ?? 0) >= 1 && (mrr.mean ?? 0) >= 1) return []
    return [{ caseId: item.caseId, recallAt10: recall.value, ndcgAt10: ndcg.value, mrr: mrr.mean }]
  }).slice(0, 20)
  const trace = traceCases.flatMap((item) => {
    const metrics = summarizeTraceMetrics([item]).overall
    if ((metrics.nodeF1.value ?? 0) >= 1 && (metrics.evidenceSupportRate.value ?? 0) >= 1) return []
    return [{
      caseId: item.caseId,
      nodeF1: metrics.nodeF1.value,
      evidenceSupportRate: metrics.evidenceSupportRate.value,
      unsupportedNodeRate: metrics.unsupportedNodeRate.value
    }]
  }).slice(0, 20)
  return { retrieval, trace }
}

function buildLimitations(caseRecords) {
  const urlMissing = caseRecords.filter((item) => !String(item.rawCase?.网址 || '').trim()).length
  const industries = [...new Set(caseRecords.map((item) => String(item.rawCase?.行业 || '').trim()).filter(Boolean))].sort()
  return [
    'AI 双轮标注可能存在共同偏差，不能替代独立专业人员验证。',
    '当前采用单一用户复核，复核者间一致性尚未评估。',
    `事故来源网址缺失 ${urlMissing}/${caseRecords.length} 条，来源缺失会降低外部核查能力。`,
    `行业覆盖不足：当前冻结样本包含 ${industries.length || 0} 个明确行业标签，不能外推至未覆盖行业。`
  ]
}

export function runInternalValidation({
  snapshot,
  algorithmArtifacts,
  thresholds,
  bootstrapIterations = 1000
} = {}) {
  if (!snapshot?.manifest || !snapshot?.files) throw new TypeError('A loaded validation snapshot is required')
  if (!algorithmArtifacts || typeof algorithmArtifacts !== 'object') throw new TypeError('Algorithm artifacts are required')
  const iterations = Number(bootstrapIterations)
  if (!Number.isInteger(iterations) || iterations <= 0) throw new Error('Bootstrap iterations must be a positive integer')
  const manifest = snapshot.manifest
  const frozenThresholds = manifest.thresholds || DEFAULT_VALIDATION_THRESHOLDS
  const failures = integrityFailures(snapshot, algorithmArtifacts, thresholds)
  const caseRecords = snapshot.files['cases.jsonl'] || []
  const retrievalGold = snapshot.files['retrieval-judgments.jsonl'] || []
  const traceGold = snapshot.files['trace-annotations.jsonl'] || []
  const coverage = coverageFailure(caseRecords, retrievalGold, traceGold, algorithmArtifacts.retrieval, algorithmArtifacts.trace)
  if (coverage) failures.push(coverage)

  const base = {
    projectId: manifest.projectId,
    validationStatus: 'research',
    status: 'failed',
    exitCode: 1,
    metadata: {
      snapshotHash: manifest.snapshotHash,
      datasetSignature: manifest.datasetSignature,
      algorithmVersion: manifest.algorithmVersion,
      featureSchemaVersion: manifest.featureSchemaVersion,
      handbookHash: manifest.handbookHash,
      caseCount: manifest.caseCount,
      calibrationCount: manifest.partitionCounts?.calibration,
      sealedTestCount: manifest.partitionCounts?.test,
      reviewCount: manifest.reviewCount,
      requiredReviewCount: manifest.requiredReviewCount,
      generatedAt: new Date().toISOString()
    },
    thresholds: frozenThresholds,
    metrics: {},
    confidenceIntervals: {},
    failures,
    failedExamples: { retrieval: [], trace: [] },
    limitations: buildLimitations(caseRecords)
  }
  if (failures.length > 0) return base

  const retrievalById = byCaseId(retrievalGold)
  const traceById = byCaseId(traceGold)
  const retrievalArtifactsById = byCaseId(algorithmArtifacts.retrieval)
  const traceArtifactsById = byCaseId(algorithmArtifacts.trace)
  const retrievalCases = buildRetrievalCases(caseRecords, retrievalById, retrievalArtifactsById)
  const traceCases = buildTraceCases(caseRecords, traceById, traceArtifactsById)
  const retrievalSets = metricSets(retrievalCases, summarizeRetrievalMetrics)
  const traceSets = metricSets(traceCases, summarizeTraceMetrics)
  const metrics = {
    retrieval: { calibration: retrievalSets.calibration, test: retrievalSets.test, all: retrievalSets.all },
    trace: { calibration: traceSets.calibration, test: traceSets.test, all: traceSets.all }
  }
  const retrievalOverall = metrics.retrieval.test.overall
  const traceOverall = metrics.trace.test.overall
  const gateFailures = [
    metricFailure('RETRIEVAL_RECALL_AT_10', '封闭测试集 Recall@10', retrievalOverall.recallAt10.mean, frozenThresholds.retrieval.recallAt10),
    metricFailure('RETRIEVAL_NDCG_AT_10', '封闭测试集 nDCG@10', retrievalOverall.ndcgAt10.mean, frozenThresholds.retrieval.ndcgAt10),
    metricFailure('RETRIEVAL_MRR', '封闭测试集 MRR', retrievalOverall.mrr.mean, frozenThresholds.retrieval.mrr),
    metricFailure('TRACE_NODE_PRECISION', '封闭测试集原因节点 Precision', traceOverall.nodePrecision.value, frozenThresholds.trace.nodePrecision),
    metricFailure('TRACE_NODE_RECALL', '封闭测试集原因节点 Recall', traceOverall.nodeRecall.value, frozenThresholds.trace.nodeRecall),
    metricFailure('TRACE_NODE_F1', '封闭测试集原因节点 F1', traceOverall.nodeF1.value, frozenThresholds.trace.nodeF1),
    metricFailure('TRACE_LEVEL_MACRO_F1', '封闭测试集 AcciMap 层级 Macro-F1', traceOverall.levelMacroF1.value, frozenThresholds.trace.levelMacroF1),
    metricFailure('TRACE_EVIDENCE_SUPPORT_RATE', '封闭测试集证据支撑率', traceOverall.evidenceSupportRate.value, frozenThresholds.trace.evidenceSupportRate),
    metricFailure('TRACE_UNSUPPORTED_NODE_RATE', '封闭测试集无依据节点比例', traceOverall.unsupportedNodeRate.value, frozenThresholds.trace.unsupportedNodeRateMax, 'max')
  ].filter(Boolean)
  const confidenceIntervals = buildIntervals(
    retrievalSets.testCases,
    traceSets.testCases,
    iterations,
    Number(manifest.seed || 20260713)
  )
  const passed = gateFailures.length === 0
  return {
    ...base,
    validationStatus: passed ? 'internally-validated' : 'research',
    status: passed ? 'passed' : 'failed',
    exitCode: passed ? 0 : 1,
    metrics,
    confidenceIntervals,
    failures: gateFailures,
    failedExamples: failedExamples(retrievalSets.testCases, traceSets.testCases)
  }
}
