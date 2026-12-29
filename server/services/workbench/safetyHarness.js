import { performance } from 'node:perf_hooks'

import { DEFAULT_VALIDATION_THRESHOLDS } from '../../validation/runValidation.js'
import { summarizeRetrievalMetrics } from '../../validation/metrics/retrieval.js'
import { summarizeTraceMetrics } from '../../validation/metrics/trace.js'
import { predictConsequences } from './consequencePredictionEngine.js'
import { evaluateOccurrenceRisk } from './occurrenceRiskEngine.js'
import { WORKBENCH_ALGORITHM_VERSION } from './overview.js'

export const SAFETY_HARNESS_DOMAIN = 'process-safety'

function round(value) {
  return Number(value.toFixed(3))
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  const value = sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle]
  return round(value)
}

function task(id, status, fields = {}) {
  return { id, status, ...fields }
}

function ratioTask(id, metric, threshold, comparator = 'min') {
  if (!metric || metric.status !== 'evaluable' || !Number.isFinite(Number(metric.mean ?? metric.value))) {
    return task(id, 'not-evaluable', {
      value: null,
      threshold,
      unit: 'ratio',
      reason: '没有可评测的专业标注。'
    })
  }
  const value = Number(metric.mean ?? metric.value)
  const passed = comparator === 'max' ? value <= threshold : value >= threshold
  return task(id, passed ? 'passed' : 'failed', { value, threshold, comparator, unit: 'ratio' })
}

async function timeCalls(items, operation) {
  const observations = []
  for (const item of items) {
    const startedAt = performance.now()
    await operation(item)
    observations.push(round(performance.now() - startedAt))
  }
  return observations
}

async function checkConsequenceShare() {
  const corpus = [
    { id: '1', 事故名称: '查询事故', 事故类型: '泄漏' },
    { id: '2', 事故名称: '高分爆炸', 事故类型: '爆炸' },
    { id: '3', 事故名称: '低分泄漏', 事故类型: '泄漏' },
    { id: '4', 事故名称: '中分爆炸', 事故类型: '爆炸' }
  ]
  const result = await predictConsequences(corpus[0], {
    accidents: corpus,
    retrieval: {
      status: 'research',
      method: 'bm25+structured',
      scoreKind: 'ranking-score',
      items: [
        { id: '2', score: 0.95, rank: 1 },
        { id: '3', score: 0.05, rank: 2 },
        { id: '4', score: 0.2, rank: 3 }
      ],
      limitations: []
    }
  })
  const explosion = result.predictions.find((item) => item.accidentType === '爆炸')
  const expected = Number((((1 / 61) + (1 / 63)) / ((1 / 61) + (1 / 62) + (1 / 63))).toFixed(4))
  const passed = result.method === 'retrieval-empirical-distribution'
    && explosion?.empiricalShare === expected
    && explosion?.intervalMethod === 'kish-wilson'
    && explosion.typicalCases.every((item) => item.scoreKind === 'ranking-score')
  return task('consequence.unweighted-share', passed ? 'passed' : 'failed', {
    value: explosion?.empiricalShare ?? null,
    threshold: expected,
    unit: 'share',
    method: result.method,
    reason: '经验占比按 RRF 核加权，排序分不是权重，也不是发生概率。'
  })
}

export async function runSafetyHarness(input = {}) {
  const accidents = Array.isArray(input.accidents) ? input.accidents : []
  const sampleLimit = Math.max(0, Number(input.sampleLimit) || 0)
  const sample = accidents.slice(0, sampleLimit)
  const algorithmVersion = input.algorithmVersion || WORKBENCH_ALGORITHM_VERSION
  const datasetSignature = input.datasetSignature || ''
  const analysisInput = { accidents, datasetSignature, algorithmVersion }
  const tasks = []

  const occurrence = evaluateOccurrenceRisk({ accidentCases: accidents })
  tasks.push(task('occurrence-risk.gate', occurrence.status === 'disabled' ? 'passed' : 'failed', {
    value: occurrence.status,
    threshold: 'disabled',
    reason: '只有历史事故时，发生概率门保持关闭。'
  }))
  tasks.push(await checkConsequenceShare())

  if (typeof input.buildBaseBundle !== 'function' || sample.length === 0) {
    tasks.push(task('latency.base-bundle', 'not-evaluable', {
      unit: 'ms',
      reason: sample.length === 0 ? '没有事故案例。' : '未提供基础分析函数。'
    }))
  } else {
    const observations = await timeCalls(sample, (accident) => input.buildBaseBundle(accident, analysisInput))
    tasks.push(task('latency.base-bundle', 'passed', {
      value: median(observations),
      unit: 'ms',
      sampleCount: observations.length,
      observationsMs: observations
    }))
  }

  if (typeof input.buildDeepVerifiedBundle !== 'function' || typeof input.buildBaseBundle !== 'function' || sample.length === 0) {
    tasks.push(task('latency.deep-verification', 'not-evaluable', {
      unit: 'ms',
      reason: '深度校验需要基础分析函数、深度分析函数和至少一条事故。'
    }))
  } else {
    const deepInput = {
      ...analysisInput,
      ...(typeof input.runPythonService === 'function' ? { runPythonService: input.runPythonService } : {})
    }
    const prepared = []
    for (const accident of sample) {
      prepared.push([accident, await input.buildBaseBundle(accident, analysisInput)])
    }
    const observations = await timeCalls(prepared, ([accident, base]) => input.buildDeepVerifiedBundle(base, accident, deepInput))
    tasks.push(task('latency.deep-verification', 'passed', {
      value: median(observations),
      unit: 'ms',
      sampleCount: observations.length,
      observationsMs: observations,
      semanticRetrieval: typeof input.runPythonService === 'function'
    }))
  }

  tasks.push(task('retrieval.semantic', typeof input.runPythonService === 'function' ? 'passed' : 'not-evaluable', {
    reason: typeof input.runPythonService === 'function'
      ? '本次运行接入了 Python 语义检索。'
      : '本次运行未接入 Python，语义检索不计入准确度。'
  }))

  const retrievalCases = Array.isArray(input.retrievalCases) ? input.retrievalCases : []
  if (retrievalCases.length === 0) {
    const thresholds = DEFAULT_VALIDATION_THRESHOLDS.retrieval
    const emptyRetrieval = [
      ['retrieval.recall-at-10', thresholds.recallAt10],
      ['retrieval.ndcg-at-10', thresholds.ndcgAt10],
      ['retrieval.mrr', thresholds.mrr]
    ]
    for (const [id, threshold] of emptyRetrieval) {
      tasks.push(task(id, 'not-evaluable', {
        value: null,
        threshold,
        unit: 'ratio',
        reason: '没有冻结的检索评判。'
      }))
    }
  } else {
    const summary = summarizeRetrievalMetrics(retrievalCases).overall
    const thresholds = DEFAULT_VALIDATION_THRESHOLDS.retrieval
    tasks.push(ratioTask('retrieval.recall-at-10', summary.recallAt10, thresholds.recallAt10))
    tasks.push(ratioTask('retrieval.ndcg-at-10', summary.ndcgAt10, thresholds.ndcgAt10))
    tasks.push(ratioTask('retrieval.mrr', summary.mrr, thresholds.mrr))
  }

  const traceCases = Array.isArray(input.traceCases) ? input.traceCases : []
  if (traceCases.length === 0) {
    tasks.push(task('trace.node-f1', 'not-evaluable', {
      value: null,
      threshold: DEFAULT_VALIDATION_THRESHOLDS.trace.nodeF1,
      unit: 'ratio',
      reason: '没有冻结的溯源标注。'
    }))
  } else {
    const summary = summarizeTraceMetrics(traceCases).overall
    tasks.push(ratioTask('trace.node-f1', summary.nodeF1, DEFAULT_VALIDATION_THRESHOLDS.trace.nodeF1))
  }

  const failed = tasks.filter((item) => item.status === 'failed')
  return {
    domain: SAFETY_HARNESS_DOMAIN,
    algorithmVersion,
    dataset: {
      accidentCount: accidents.length,
      sampleCount: sample.length,
      datasetSignature
    },
    tasks,
    status: failed.length > 0 ? 'failed' : 'passed',
    exitCode: failed.length > 0 ? 1 : 0,
    limitations: [
      'not-evaluable 表示这项还不能打准确度分，不表示算法合格。',
      '发生概率模型在缺少正常运行和暴露数据时保持关闭，不会用历史事故案例编造概率。',
      '后果经验占比描述相似历史案例，不代表设备未来事故发生概率。'
    ]
  }
}
