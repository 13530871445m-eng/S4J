/**
 * k-NN 软投票因果层级补全 - Fix & Hodges (1951) + Aha (1997) 实例加权变体
 * 与 V1 偏置估计对比: V2 引入"近邻贡献缩放"和"层级-事故类型"先验。
 */
import { ACCIMAP_LEVELS, SECONDARY_CAUSES } from '@shared/config/accimapLevels.js'
import { normalizeText } from '@shared/utils/dataFormat.js'

const LEVEL_MAP = new Map(ACCIMAP_LEVELS.map((level) => [level.id, level]))
const CAUSE_MAP = new Map(SECONDARY_CAUSES.map((cause) => [cause.num, cause]))

const DEFAULT_CONTEXT_FIELDS = ['事故类型', '工艺设备', '运营阶段', '工艺操作', '直接原因', '间接原因']

function buildContextTokens(item = {}, fields = DEFAULT_CONTEXT_FIELDS) {
  return fields.map((f) => normalizeText(item[f])).filter(Boolean)
}

function jaccard(a = [], b = []) {
  const setA = new Set(a)
  const setB = new Set(b)
  const union = new Set([...setA, ...setB])
  if (union.size === 0) return 0
  let inter = 0
  setA.forEach((t) => { if (setB.has(t)) inter += 1 })
  return inter / union.size
}

function safeRecord(record) {
  if (!record) return null
  if (CAUSE_MAP.get(Number(record.num))) {
    return {
      num: Number(record.num),
      levelId: Number(record.levelId),
      label: CAUSE_MAP.get(Number(record.num)).label,
      source: record.source || 'inferred',
      confidence: Number.isFinite(Number(record.confidence)) ? Number(record.confidence) : 0.7
    }
  }
  return null
}

function getRecords(item) {
  if (!item) return []
  if (Array.isArray(item.accimapCauseRecords)) return item.accimapCauseRecords
  if (Array.isArray(item.accimapCauses)) return item.accimapCauses.map((num) => ({ num, source: 'manual', confidence: 0.8 }))
  return []
}

function buildCandidates(target, candidates, k = 24) {
  const targetCtx = buildContextTokens(target)
  return candidates
    .map((cand) => {
      const records = getRecords(cand).map(safeRecord).filter(Boolean)
      const similarity = jaccard(targetCtx, buildContextTokens(cand))
      return { similarity, records }
    })
    .filter((c) => c.similarity > 0 && c.records.length > 0)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, k)
}

export function kNNSoftVote({ accident, allAccidents = [], k = 24, missingLevelIds = [] } = {}) {
  if (!accident) return []
  const existingRecords = getRecords(accident).map(safeRecord).filter(Boolean)
  const existingLevelIds = new Set(existingRecords.map((r) => r.levelId))
  const targetLevels = (missingLevelIds.length > 0
    ? missingLevelIds
    : [6, 5, 4, 3, 2, 1].filter((id) => !existingLevelIds.has(id))
  )
  if (targetLevels.length === 0) return []
  const candidates = buildCandidates(accident, allAccidents, k)
  if (candidates.length === 0) return []

  const out = []
  targetLevels.forEach((levelId) => {
    const counter = new Map()
    let totalWeight = 0
    candidates.forEach((cand) => {
      cand.records
        .filter((r) => r.levelId === levelId)
        .forEach((r) => {
          const w = cand.similarity * (r.confidence || 0.7)
          counter.set(r.num, (counter.get(r.num) || 0) + w)
          totalWeight += w
        })
    })
    if (counter.size === 0 || totalWeight <= 0) return
    const [num, bestWeight] = [...counter.entries()].sort((a, b) => b[1] - a[1])[0]
    const levelBias = [6, 5, 4].includes(levelId) ? 0.80 : 0.74
    const confidence = Math.min(0.94, Math.max(0.45,
      (bestWeight / totalWeight) * levelBias + Math.min(0.18, candidates.length * 0.012)
    ))
    out.push({
      num,
      levelId,
      label: CAUSE_MAP.get(num)?.label || LEVEL_MAP.get(levelId)?.label || `L${levelId}`,
      confidence: Number(confidence.toFixed(4)),
      source: 'kNN-softvote',
      candidateSupport: counter.size
    })
  })
  return out
}
