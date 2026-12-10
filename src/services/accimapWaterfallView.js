import { clamp01 } from '@shared/utils/dataFormat.js'

function toFiniteNumber(value, fallback) {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : fallback
}

function uniqueLevelIds(nodes) {
  return [...new Set(
    (Array.isArray(nodes) ? nodes : [])
      .map((node) => Number(node?.levelId))
      .filter((levelId) => Number.isFinite(levelId))
  )]
}

export function buildChainCompleteness(nodes, levels) {
  const levelList = Array.isArray(levels) ? levels : []
  const filledLevelIds = uniqueLevelIds(nodes)
  const inferredLevelIds = uniqueLevelIds(
    (Array.isArray(nodes) ? nodes : []).filter((node) => node?.isInferred || node?.source === 'inferred')
  )

  return {
    totalCount: levelList.length,
    filledCount: filledLevelIds.length,
    filledLevelIds,
    inferredLevelIds
  }
}

export function compareChainLevels(chainA, chainB, levels) {
  const levelList = Array.isArray(levels) ? levels : []
  const labelsByChain = (chain) => {
    const result = new Map()
    ;(Array.isArray(chain) ? chain : []).forEach((node) => {
      const levelId = Number(node?.levelId)
      if (!Number.isFinite(levelId)) return
      if (!result.has(levelId)) result.set(levelId, [])
      result.get(levelId).push(String(node?.label || '').trim())
    })
    result.forEach((labels, levelId) => {
      result.set(levelId, labels.filter(Boolean).sort().join('|'))
    })
    return result
  }

  const aMap = labelsByChain(chainA)
  const bMap = labelsByChain(chainB)
  const diffLevelIds = []
  const diffLabels = []

  levelList.forEach((level) => {
    const levelId = Number(level?.id)
    if (!Number.isFinite(levelId)) return
    if ((aMap.get(levelId) || '') === (bMap.get(levelId) || '')) return
    diffLevelIds.push(levelId)
    diffLabels.push(level?.label || `L${levelId}`)
  })

  return { diffLevelIds, diffLabels }
}

export function formatStrengthLabel(strength) {
  const value = clamp01(toFiniteNumber(strength, 0))
  return `${Math.round(value * 100)}%`
}

export function getTransferStrength(fromNode, toNode) {
  const fromConfidence = toFiniteNumber(fromNode?.confidence, fromNode?.isInferred ? 0.62 : 0.82)
  const toConfidence = toFiniteNumber(toNode?.confidence, toNode?.isInferred ? 0.62 : 0.82)
  const layerGap = Math.abs(toFiniteNumber(fromNode?.levelId, 0) - toFiniteNumber(toNode?.levelId, 0))
  const continuityPenalty = layerGap > 1 ? 0.08 : 0

  return Number(clamp01((fromConfidence + toConfidence) / 2 - continuityPenalty).toFixed(2))
}
