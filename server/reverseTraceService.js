/**
 * server/reverseTraceService.js — 反向溯源服务
 * 用户输入事故结果描述 → 反推原因路径
 * 算法优先级: SBERT相似匹配 → BN MPE → kNN → 统计回退
 */
import { ACCIMAP_LEVELS, SECONDARY_CAUSES } from '../shared/config/accimapLevels.js'
import { normalizeText } from '../shared/utils/dataFormat.js'
import { scoreQueryAgainstAccidents } from './services/workbench/embeddingCache.js'

const CAUSE_MAP = Object.fromEntries(
  SECONDARY_CAUSES.map((c) => [c.num, { num: c.num, levelId: c.levelId, label: c.label }])
)

function buildCauseMap() { return CAUSE_MAP }

function buildSemanticQuery(accident = {}) {
  const fields = ['事故名称', '事故类型', '工艺设备', '单元操作', '工艺操作', '运营阶段', '化工工艺']
  return fields
    .map((f) => normalizeText(accident[f] || ''))
    .filter(Boolean)
    .join(' ')
}

export function buildBnEvidences(accident = {}) {
  const evidence = {}
  const causes = Array.isArray(accident.accimapCauses) ? accident.accimapCauses : []
  causes.forEach((num) => {
    evidence[`C${num}`] = 1
  })
  const seen = new Set()
  causes.forEach((num) => {
    const cause = SECONDARY_CAUSES.find((c) => c.num === num)
    if (cause && !seen.has(cause.levelId)) {
      seen.add(cause.levelId)
      evidence[`L${cause.levelId}`] = 1
    }
  })
  return evidence
}

function normalizeSimilarityScore(value) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return 0
  return Math.max(0, Math.min(1, numeric))
}

function formatCausePath(mpeResult, causeMap) {
  const activeCauses = []
  for (const [key, value] of Object.entries(mpeResult)) {
    if (value === 1 && key.startsWith('C')) {
      const num = parseInt(key.slice(1), 10)
      const cause = causeMap[num]
      if (cause) {
        const levelInfo = ACCIMAP_LEVELS.find((l) => l.id === cause.levelId)
        activeCauses.push({
          num: cause.num,
          levelId: cause.levelId,
          label: cause.label,
          levelLabel: levelInfo?.label || `Level ${cause.levelId}`,
          levelColor: levelInfo?.color || '#999'
        })
      }
    }
  }
  activeCauses.sort((a, b) => b.levelId - a.levelId || a.num - b.num)
  return activeCauses
}

function buildLayeredChain(activeCauses) {
  const layers = {}
  activeCauses.forEach((c) => {
    if (!layers[c.levelId]) {
      const levelInfo = ACCIMAP_LEVELS.find((l) => l.id === c.levelId)
      layers[c.levelId] = {
        levelId: c.levelId,
        levelLabel: levelInfo?.label || '',
        levelColor: levelInfo?.color || '#999',
        causes: []
      }
    }
    layers[c.levelId].causes.push({ num: c.num, label: c.label })
  })
  return Object.values(layers).sort((a, b) => b.levelId - a.levelId)
}

function countMatchingCauses(inputCauses, caseCauses) {
  if (!Array.isArray(inputCauses) || !Array.isArray(caseCauses)) return 0
  const set = new Set(caseCauses.map(Number))
  return inputCauses.filter((n) => set.has(Number(n))).length
}

function collectStats(accidents, field, limit = 5) {
  const counter = new Map()
  accidents.forEach((a) => {
    const v = normalizeText(a[field])
    if (v) counter.set(v, (counter.get(v) || 0) + 1)
  })
  return [...counter.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([value, count]) => ({ value, count }))
}

function collectAllCauseStats(accidents, limit = 10) {
  const counter = new Map()
  accidents.forEach((a) => {
    const causes = Array.isArray(a.accimapCauses) ? a.accimapCauses : []
    causes.forEach((num) => {
      const cause = SECONDARY_CAUSES.find((c) => c.num === num)
      if (cause) {
        const key = `${cause.levelId}:${cause.num}:${cause.label}`
        counter.set(key, (counter.get(key) || 0) + 1)
      }
    })
  })
  return [...counter.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key, count]) => {
      const parts = key.split(':')
      const levelInfo = ACCIMAP_LEVELS.find((l) => l.id === Number(parts[0]))
      return {
        levelId: Number(parts[0]),
        num: Number(parts[1]),
        label: parts.slice(2).join(':'),
        levelLabel: levelInfo?.label || '',
        count
      }
    })
}

export async function buildReverseTrace(inputAccident, options = {}) {
  const { runPythonService, getAllAccidents } = options
  if (!runPythonService || !getAllAccidents) {
    return { status: 'error', message: '缺少 runPythonService 或 getAllAccidents' }
  }

  const allAccidents = getAllAccidents()
  if (allAccidents.length === 0) {
    return { status: 'error', message: '数据库中没有事故记录，无法溯源' }
  }

  const queryText = buildSemanticQuery(inputAccident)
  if (!queryText) {
    return { status: 'error', message: '输入的事故描述不完整，需要事故名称或类型等关键信息' }
  }

  // ── Step 1: 关键词粗筛（控制 SBERT 编码量在 100 条内，防止超时） ──
  const queryWords = queryText.split(/\s+/).filter((w) => w.length > 0)
  const preFiltered = allAccidents
    .map((a) => {
      const text = buildSemanticQuery(a)
      const hits = queryWords.reduce((n, w) => n + (text.includes(w) ? 1 : 0), 0)
      return { accident: a, text, hits }
    })
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 100)
  if (preFiltered.length === 0) {
    preFiltered.push(...allAccidents.slice(0, 100).map((a) => ({ accident: a, text: buildSemanticQuery(a), hits: 0 })))
  }

  // ── Step 2: SBERT 语义相似匹配（粗筛后 ≤100 条；corpus embeddings 走缓存，仅编码查询文本） ──
  let similarCases = []
  let sbWeightedAccidents = [...allAccidents]
  try {
    const scores = await scoreQueryAgainstAccidents(
      queryText,
      preFiltered.map((x) => x.accident),
      {
        runPythonService,
        textOf: buildSemanticQuery,
        variant: 'reverse',
        fullAccidents: allAccidents
      }
    )
    if (Array.isArray(scores) && scores.length === preFiltered.length) {
      const scored = preFiltered
        .map((x, i) => ({
          accident: x.accident,
          score: normalizeSimilarityScore(scores[i] ?? 0)
        }))
        .sort((a, b) => b.score - a.score)
      similarCases = scored.slice(0, 10)
      const topK = similarCases.filter((s) => s.score > 0.3).slice(0, 8)
      const weighted = [...preFiltered.map((x) => x.accident)]
      topK.forEach((s) => {
        const dupes = Math.round(s.score * 5)
        for (let i = 0; i < dupes; i++) {
          weighted.push(s.accident)
        }
      })
      sbWeightedAccidents = weighted
    }
  } catch (e) {
    console.warn('[reverseTrace] SBERT 语义匹配失败，使用全量数据', e.message)
  }

  // ── Step 2: 测试部分输入致因 → 缩小匹配范围 ──
  if (Array.isArray(inputAccident.accimapCauses) && inputAccident.accimapCauses.length > 0) {
    const inputCauses = inputAccident.accimapCauses.map(Number)
    sbWeightedAccidents.sort((a, b) => {
      const ca = Array.isArray(a.accimapCauses) ? a.accimapCauses : []
      const cb = Array.isArray(b.accimapCauses) ? b.accimapCauses : []
      return countMatchingCauses(inputCauses, cb) - countMatchingCauses(inputCauses, ca)
    })
  }

  // ── Step 3: BN 构建 + MPE 推理 ──
  let mpeResult = null
  let bnStatus = 'unavailable'
  try {
    const bnPayload = {
      cmd: 'build',
      accidents: sbWeightedAccidents.slice(0, Math.min(sbWeightedAccidents.length, 100)),
      cause_map: buildCauseMap()
    }
    const bnModel = await runPythonService('bn_service.py', bnPayload, 90000)
    if (bnModel?.status === 'ok') {
      const evidence = buildBnEvidences(inputAccident)
      const allCauseNodes = SECONDARY_CAUSES.map((c) => `C${c.num}`)
      const allLevelNodes = [1, 2, 3, 4, 5, 6].map((i) => `L${i}`)
      const mpePayload = {
        cmd: 'mpe',
        model: bnModel,
        evidence,
        variables: [...allLevelNodes, ...allCauseNodes, 'accident']
      }
      const mpeResp = await runPythonService('bn_service.py', mpePayload, 60000)
      if (mpeResp?.status === 'ok') {
        mpeResult = mpeResp.mpe
        bnStatus = 'ok'
      }
    }
  } catch (e) {
    console.warn('[reverseTrace] BN MPE 失败，回退统计模式:', e.message)
  }

  // ── Step 4: 解析结果 ──
  let activeCauses = []
  if (mpeResult) {
    activeCauses = formatCausePath(mpeResult, CAUSE_MAP)
  }

  // ── 统计回退 ──
  const statsCauses = collectAllCauseStats(similarCases.length > 0
    ? similarCases.slice(0, 20).map((s) => s.accident)
    : allAccidents, 15)

  const topDirectCauses = collectStats(similarCases.length > 0 ? similarCases.map((s) => s.accident) : allAccidents, '直接原因', 5)
  const topIndirectCauses = collectStats(similarCases.length > 0 ? similarCases.map((s) => s.accident) : allAccidents, '间接原因', 5)
  const topEquipments = collectStats(similarCases.length > 0 ? similarCases.map((s) => s.accident) : allAccidents, '工艺设备', 5)
  const topOperations = collectStats(similarCases.length > 0 ? similarCases.map((s) => s.accident) : allAccidents, '工艺操作', 5)

  const avgDeaths = similarCases.length > 0
    ? (similarCases.reduce((s, c) => s + (Number(c.accident.死亡人数) || 0), 0) / similarCases.length).toFixed(1)
    : null

  const matchingPool = similarCases.length > 0 ? similarCases : allAccidents.map((a) => ({ accident: a, score: 0 }))

  return {
    status: 'ok',
    query: {
      accidentName: inputAccident.事故名称 || '',
      accidentType: inputAccident.事故类型 || '',
      processEquip: inputAccident.工艺设备 || '',
      processOperation: inputAccident.工艺操作 || '',
      operationStage: inputAccident.运营阶段 || '',
      accidentLevel: inputAccident.事故等级 || '',
      semanticQuery: queryText
    },
    trace: {
      method: bnStatus === 'ok' ? 'bn_mpe' : 'statistical',
      bnStatus,
      totalSamples: allAccidents.length,
      similarSampleCount: similarCases.filter((s) => s.score > 0.3).length,
      topSimilarScore: similarCases.length > 0 ? Number(similarCases[0].score.toFixed(3)) : 0
    },
    causeChain: buildLayeredChain(activeCauses),
    activeCauses,
    statsCauses,
    topDirectCauses,
    topIndirectCauses,
    topEquipments,
    topOperations,
    similarCases: similarCases.slice(0, 8).map((s) => ({
      id: s.accident.id,
      name: normalizeText(s.accident.事故名称 || ''),
      type: normalizeText(s.accident.事故类型 || ''),
      score: Number(s.score.toFixed(3)),
      causes: (s.accident.accimapCauses || []).map((num) => {
        const cause = SECONDARY_CAUSES.find((c) => c.num === num)
        return cause ? { num: cause.num, label: cause.label } : null
      }).filter(Boolean)
    })),
    forecast: {
      avgDeaths,
      avgInjuries: similarCases.length > 0
        ? (similarCases.reduce((s, c) => s + (Number(c.accident.受伤人数) || 0), 0) / similarCases.length).toFixed(1)
        : null,
      topAccidentTypes: collectStats(similarCases.length > 0 ? similarCases.map((s) => s.accident) : allAccidents, '事故类型', 5)
    }
  }
}
