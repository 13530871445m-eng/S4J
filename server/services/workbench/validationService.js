import { createHash } from 'node:crypto'

function caseTime(item) {
  const value = String(item?.时间 ?? item?.发生时间 ?? item?.年份 ?? '')
  const timestamp = Date.parse(value)
  if (Number.isFinite(timestamp)) return timestamp
  const year = Number(value.slice(0, 4))
  return Number.isFinite(year) ? Date.UTC(year, 0, 1) : 0
}

function signature(cases) {
  const payload = cases.map((item) => [item?.id, item?.事故类型, item?.时间 ?? item?.发生时间 ?? ''])
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16)
}

function safeShare(value) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : 0
}

export async function validateConsequenceModel(cases = [], predictor, options = {}) {
  const safeCases = Array.isArray(cases) ? [...cases] : []
  const minimumCases = Math.max(10, Number(options.minimumCases) || 20)
  if (safeCases.length < minimumCases || typeof predictor !== 'function') {
    return {
      id: `consequence-validation-${signature(safeCases)}`,
      status: 'data-insufficient',
      caseCount: safeCases.length,
      minimumCases,
      datasetSignature: signature(safeCases),
      split: null,
      metrics: null,
      limitations: [`验证至少需要 ${minimumCases} 条具有时间和结果标签的案例。`]
    }
  }

  safeCases.sort((left, right) => caseTime(left) - caseTime(right))
  const splitIndex = Math.max(1, Math.floor(safeCases.length * 0.8))
  const trainingCases = safeCases.slice(0, splitIndex)
  const holdoutCases = safeCases.slice(splitIndex)
  const labels = [...new Set(safeCases.map((item) => String(item.事故类型 || '未分类')))]
  const perLabel = new Map(labels.map((label) => [label, { tp: 0, fp: 0, fn: 0 }]))
  let top1Hits = 0
  let top3Hits = 0
  let brierSum = 0
  let confidenceSum = 0
  let correctnessSum = 0

  for (const actual of holdoutCases) {
    const result = await predictor(actual, { trainingCases })
    const predictions = Array.isArray(result?.predictions) ? result.predictions : []
    const actualLabel = String(actual.事故类型 || '未分类')
    const topLabels = predictions.slice(0, 3).map((item) => String(item.accidentType))
    const predictedLabel = topLabels[0] || ''
    const topShare = safeShare(predictions[0]?.empiricalShare)
    const correct = predictedLabel === actualLabel ? 1 : 0
    if (correct) top1Hits += 1
    if (topLabels.includes(actualLabel)) top3Hits += 1
    confidenceSum += topShare
    correctnessSum += correct

    for (const label of labels) {
      const predictedShare = safeShare(predictions.find((item) => item.accidentType === label)?.empiricalShare)
      const observed = label === actualLabel ? 1 : 0
      brierSum += (predictedShare - observed) ** 2
    }

    for (const label of labels) {
      const stats = perLabel.get(label)
      if (predictedLabel === label && actualLabel === label) stats.tp += 1
      else if (predictedLabel === label) stats.fp += 1
      else if (actualLabel === label) stats.fn += 1
    }
  }

  const macroF1 = labels.reduce((sum, label) => {
    const { tp, fp, fn } = perLabel.get(label)
    const precision = tp / Math.max(1, tp + fp)
    const recall = tp / Math.max(1, tp + fn)
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0
    return sum + f1
  }, 0) / Math.max(1, labels.length)
  const count = Math.max(1, holdoutCases.length)
  const metrics = {
    macroF1: Number(macroF1.toFixed(4)),
    top1Accuracy: Number((top1Hits / count).toFixed(4)),
    top3HitRate: Number((top3Hits / count).toFixed(4)),
    brierScore: Number((brierSum / (count * Math.max(1, labels.length))).toFixed(4)),
    calibrationError: Number(Math.abs(confidenceSum / count - correctnessSum / count).toFixed(4))
  }

  return {
    id: `consequence-validation-${signature(safeCases)}`,
    status: 'research',
    caseCount: safeCases.length,
    minimumCases,
    datasetSignature: signature(safeCases),
    split: { method: 'time-holdout', trainingCount: trainingCases.length, holdoutCount: holdoutCases.length },
    metrics,
    limitations: ['验证报告已计算，但模型发布状态仍需与预定义基线和门槛比较。']
  }
}
