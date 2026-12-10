/**
 * AcciMap 跨层因果转移概率学习
 * 标准: Pearl (2009) Causality, Ch. 3 (do-calculus)
 *       Vemuri (2020) Bayesian Causal Inference in Observational Studies
 */
import { ACCIMAP_LEVELS, SECONDARY_CAUSES } from '@shared/config/accimapLevels.js'

const CAUSE_MAP = new Map(SECONDARY_CAUSES.map((cause) => [cause.num, cause]))
const LEVEL_IDS = ACCIMAP_LEVELS.map((l) => l.id).sort((a, b) => b - a)

function getRecords(accident = {}) {
  if (Array.isArray(accident.accimapCauseRecords)) return accident.accimapCauseRecords
  if (Array.isArray(accident.accimapCauses)) return accident.accimapCauses.map((num) => ({ num, levelId: CAUSE_MAP.get(num)?.levelId, confidence: 0.7 }))
  return []
}

function ensurePair(matrix, fromLevel, toLevel) {
  const key = `${fromLevel}->${toLevel}`
  if (!matrix.has(key)) matrix.set(key, { from: fromLevel, to: toLevel, hits: 0, total: 0, probability: 0 })
  return matrix.get(key)
}

export function learnTransferMatrix(accidents = []) {
  const pairs = new Map()
  let pairCount = 0
  accidents.forEach((accident) => {
    const records = getRecords(accident)
    const byLevel = new Map()
    records.forEach((r) => {
      const lvl = Number(r.levelId)
      if (!lvl) return
      if (!byLevel.has(lvl)) byLevel.set(lvl, [])
      byLevel.get(lvl).push(r)
    })
    const present = [...byLevel.keys()].sort((a, b) => b - a)
    for (let i = 0; i < present.length - 1; i++) {
      const upper = byLevel.get(present[i]) || []
      const lower = byLevel.get(present[i + 1]) || []
      upper.forEach((u) => lower.forEach((l) => {
        const slot = ensurePair(pairs, present[i], present[i + 1])
        slot.hits += 1
        slot.total += 1
        pairCount += 1
      }))
    }
    present.forEach((lvl) => {
      const slot = ensurePair(pairs, lvl, lvl)
      slot.total += (byLevel.get(lvl) || []).length
    })
  })
  pairs.forEach((slot) => { slot.probability = slot.total > 0 ? Number((slot.hits / slot.total).toFixed(4)) : 0 })
  return {
    pairs: [...pairs.values()],
    sampleSize: accidents.length,
    pairCount,
    levelOrder: LEVEL_IDS
  }
}

export function simulateIntervention({ transfer, baselineScore, targetLevel, multiplier = 0.5 } = {}) {
  if (!transfer || !transfer.pairs) return { score: baselineScore, delta: 0 }
  const relevant = transfer.pairs.filter((p) => p.to === targetLevel || p.from === targetLevel)
  const avgProb = relevant.length > 0
    ? relevant.reduce((sum, p) => sum + p.probability, 0) / relevant.length
    : 0
  const reduction = avgProb * (1 - multiplier)
  const score = Number((baselineScore * (1 - reduction)).toFixed(4))
  return { score, delta: Number((baselineScore - score).toFixed(4)), avgProb: Number(avgProb.toFixed(4)) }
}
