import { getModuleVersion } from '../../../shared/config/versionRegistry.js'
import { parseEconomicLoss } from '../../../shared/utils/dataFormat.js'

const DEFAULT_LIMIT = 50
const MAX_LIMIT = 100
const MAX_GROUPS = 14

// v1.2（C4）：版本号统一从 VERSION_REGISTRY 取，避免与 fallback/scenario-analysis 等版本号散落
export const WORKBENCH_ALGORITHM_VERSION = getModuleVersion('workbench')

const KNOWN_TEXT_REPAIRS = [
  ['��分设备', '空分设备'],
  ['串��塔内', '串入塔内'],
  ['严重��果', '严重后果']
]

export function sanitizeWorkbenchText(value) {
  let result = String(value ?? '')
  for (const [corrupted, repaired] of KNOWN_TEXT_REPAIRS) result = result.replaceAll(corrupted, repaired)
  return result.replace(/\uFFFD+/g, '〔字符缺失〕')
}

function text(value) {
  return sanitizeWorkbenchText(value).trim()
}

function number(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function parseTime(value) {
  const raw = text(value)
  if (!raw) return 0
  const normalized = raw.replace(/[年月]/g, '-').replace(/日/g, '').replace(/\./g, '-').replace(/\//g, '-')
  const timestamp = Date.parse(normalized)
  if (Number.isFinite(timestamp)) return timestamp
  const year = Number(raw.match(/\d{4}/)?.[0])
  return Number.isFinite(year) ? Date.UTC(year, 0, 1) : 0
}

function normalizedRiskScore(accident) {
  const d = number(accident?.D ?? accident?.standardRisk?.D)
  if (d >= 320) return 95
  if (d >= 160) return 78
  if (d >= 70) return 58
  if (d > 0) return 32

  const deaths = number(accident?.死亡人数)
  const injuries = number(accident?.受伤人数)
  const loss = parseEconomicLoss(accident?.经济损失) ?? 0
  const consequence = Math.min(100, deaths * 16 + injuries * 3 + Math.log10(Math.max(1, loss)) * 8)
  if (consequence > 0) return Math.round(consequence)

  const level = text(accident?.事故等级)
  if (level.includes('特别重大')) return 100
  if (level.includes('重大')) return 90
  if (level.includes('较大')) return 72
  if (level.includes('一般')) return 45
  return 30
}

function riskLevelFromScore(score) {
  if (score >= 90) return '重大风险'
  if (score >= 70) return '较大风险'
  if (score >= 50) return '一般风险'
  return '低风险'
}

function riskColor(level) {
  if (level === '重大风险') return '#ef4444'
  if (level === '较大风险') return '#f97316'
  if (level === '一般风险') return '#eab308'
  return '#3b82f6'
}

function matchesFilters(accident, filters = {}) {
  const accidentType = text(accident?.事故类型) || '未分类'
  const equipment = text(accident?.工艺设备)
  const occurredAt = text(accident?.时间 ?? accident?.发生时间)
  const riskLevel = riskLevelFromScore(normalizedRiskScore(accident))

  if (text(filters.accidentType) && accidentType !== text(filters.accidentType)) return false
  if (text(filters.equipment) && !equipment.includes(text(filters.equipment))) return false
  if (text(filters.riskLevel) && riskLevel !== text(filters.riskLevel)) return false

  const occurredTimestamp = parseTime(occurredAt)
  const fromTimestamp = parseTime(filters.from)
  const toTimestamp = parseTime(filters.to)
  if (fromTimestamp && (!occurredTimestamp || occurredTimestamp < fromTimestamp)) return false
  if (toTimestamp && (!occurredTimestamp || occurredTimestamp > toTimestamp)) return false
  return true
}

export function filterAccidents(accidents = [], filters = {}) {
  return (Array.isArray(accidents) ? accidents : []).filter((accident) => matchesFilters(accident, filters))
}

function metaPayload(meta = {}) {
  return {
    cacheHit: Boolean(meta.cacheHit),
    source: 'server',
    datasetSignature: text(meta.datasetSignature),
    algorithmVersion: text(meta.algorithmVersion) || WORKBENCH_ALGORITHM_VERSION
  }
}

export function buildOverview(accidents = [], filters = {}, meta = {}) {
  const groups = new Map()
  for (const accident of filterAccidents(accidents, filters)) {
    const accidentType = text(accident?.事故类型) || '未分类'
    const score = normalizedRiskScore(accident)
    const current = groups.get(accidentType) || { accidentType, count: 0, totalRiskScore: 0, accidents: [] }
    current.count += 1
    current.totalRiskScore += score
    current.accidents.push({ id: text(accident?.id), score })
    groups.set(accidentType, current)
  }

  const resultGroups = [...groups.values()]
    .map((group) => {
      const riskScore = Number((group.totalRiskScore / Math.max(1, group.count)).toFixed(1))
      const riskLevel = riskLevelFromScore(riskScore)
      return {
        accidentType: group.accidentType,
        count: group.count,
        riskLevel,
        riskScore,
        color: riskColor(riskLevel),
        topAccidentIds: group.accidents
          .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id, 'zh-CN', { numeric: true }))
          .slice(0, 3)
          .map((item) => item.id)
      }
    })
    .sort((left, right) => right.count - left.count || right.riskScore - left.riskScore || left.accidentType.localeCompare(right.accidentType, 'zh-CN'))
    .slice(0, MAX_GROUPS)

  return {
    datasetSignature: text(meta.datasetSignature),
    algorithmVersion: text(meta.algorithmVersion) || WORKBENCH_ALGORITHM_VERSION,
    groups: resultGroups,
    meta: metaPayload(meta)
  }
}

export function buildAccidentList(accidents = [], query = {}, meta = {}) {
  const limit = Math.max(1, Math.min(MAX_LIMIT, Number(query.limit) || DEFAULT_LIMIT))
  const offset = Math.max(0, Number(query.cursor) || 0)
  const filtered = filterAccidents(accidents, query)
    .sort((left, right) => {
      const timeDiff = parseTime(right?.时间 ?? right?.发生时间) - parseTime(left?.时间 ?? left?.发生时间)
      if (timeDiff !== 0) return timeDiff
      return text(left?.id).localeCompare(text(right?.id), 'zh-CN', { numeric: true })
    })

  const page = filtered.slice(offset, offset + limit)
  const nextOffset = offset + page.length
  return {
    items: page.map((accident) => ({
      id: text(accident?.id),
      accidentName: text(accident?.事故名称 ?? accident?.事故概况) || '未命名事故',
      accidentType: text(accident?.事故类型) || '未分类',
      occurredAt: text(accident?.时间 ?? accident?.发生时间),
      riskLevel: riskLevelFromScore(normalizedRiskScore(accident)),
      deaths: number(accident?.死亡人数),
      injuries: number(accident?.受伤人数),
      equipment: text(accident?.工艺设备)
    })),
    nextCursor: nextOffset < filtered.length ? String(nextOffset) : null,
    total: filtered.length,
    datasetSignature: text(meta.datasetSignature),
    algorithmVersion: text(meta.algorithmVersion) || WORKBENCH_ALGORITHM_VERSION,
    meta: metaPayload(meta)
  }
}

export const workbenchRisk = {
  score: normalizedRiskScore,
  level: riskLevelFromScore,
  color: riskColor
}
