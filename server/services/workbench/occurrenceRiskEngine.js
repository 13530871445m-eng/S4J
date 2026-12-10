const REQUIREMENTS = Object.freeze([
  ['normal-operation-samples', (input) => Array.isArray(input.normalOperationSamples) && input.normalOperationSamples.length > 0],
  ['exposure-duration', (input) => Number(input.exposureDuration) > 0],
  ['timestamped-conditions', (input) => Array.isArray(input.timestampedConditions) && input.timestampedConditions.length > 0],
  ['alarm-history', (input) => Array.isArray(input.alarmHistory) && input.alarmHistory.length > 0],
  ['maintenance-history', (input) => Array.isArray(input.maintenanceHistory) && input.maintenanceHistory.length > 0],
  ['near-miss-events', (input) => Array.isArray(input.nearMissEvents) && input.nearMissEvents.length > 0],
  ['prediction-window', (input) => String(input.predictionWindow ?? '').trim().length > 0]
])

export function evaluateOccurrenceRisk(input = {}) {
  const missing = REQUIREMENTS
    .filter(([, predicate]) => !predicate(input))
    .map(([key]) => key)

  if (missing.length > 0) {
    return {
      status: 'disabled',
      modelId: 'occurrence-risk',
      modelVersion: '0.1.0',
      missing,
      requirements: REQUIREMENTS.map(([key]) => key),
      limitations: [
        '缺少正常运行、暴露时长或明确时间窗等必要数据，设备事故发生概率功能未启用。',
        '历史事故案例不能替代正常运行样本或设备暴露数据。'
      ]
    }
  }

  return {
    status: 'data-insufficient',
    modelId: 'occurrence-risk',
    modelVersion: '0.1.0',
    missing: [],
    requirements: REQUIREMENTS.map(([key]) => key),
    limitations: ['输入字段已具备，但尚无通过时间切分验证和概率校准的发生概率模型。']
  }
}
