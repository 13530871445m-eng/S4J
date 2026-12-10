function clamp(value, min, max) {
  const number = Number(value)
  if (!Number.isFinite(number)) return min
  return Math.max(min, Math.min(max, number))
}

export function calculateEmpiricalConsequencePriority({
  empiricalShare,
  probabilityRatio,
  severityScore,
  sampleCount
} = {}) {
  const share = clamp(empiricalShare ?? probabilityRatio, 0, 1)
  const severity = clamp(severityScore, 0, 100)
  const count = Math.max(0, Number(sampleCount) || 0)
  const evidenceSupport = clamp(Math.log1p(count) / Math.log1p(20), 0, 1)
  const priorityScore = Math.round(share * 35 + severity * 0.55 + evidenceSupport * 10)
  const priorityLevel = priorityScore >= 70 ? '高' : priorityScore >= 40 ? '中' : '低'

  return {
    scoreKind: 'descriptive-priority-score',
    priorityScore,
    priorityLevel,
    evidenceSupport: Number(evidenceSupport.toFixed(4)),
    sampleWarning: count < 3 ? '相似案例较少，经验分布不稳定。' : null,
    limitations: ['该分值仅用于排列历史后果分析优先级，不代表设备事故发生概率。']
  }
}
