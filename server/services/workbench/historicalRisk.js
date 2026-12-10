import { ACCIMAP_LEVELS } from '../../../shared/config/accimapLevels.js'
import { workbenchRisk, WORKBENCH_ALGORITHM_VERSION } from './overview.js'
import { inferAccidentGrade } from './accidentGrade.js'
import {
  ACCIDENT_GRADES,
  classifyAccidentCategory
} from '../../../shared/config/gb6441Categories.js'

const STANDARD_RISK_LEVELS = [
  { level: '重大风险', color: '#ef4444' },
  { level: '较大风险', color: '#f97316' },
  { level: '一般风险', color: '#eab308' },
  { level: '低风险', color: '#3b82f6' }
]

const ACCIDENT_GRADE_LEVELS = [
  { level: '一般事故', color: '#eab308' },
  { level: '较大事故', color: '#f97316' },
  { level: '重大事故', color: '#ef4444' },
  { level: '特别重大事故', color: '#991b1b' }
]

/**
 * GB 6441-2025 27 类 → 8 大类聚合，用于风险矩阵行标签，压缩矩阵观感。
 * 每个大类下的成员必须覆盖全部 27 个类别标签，避免遗漏导致误归"其他"。
 */
const GB6441_MAJOR_GROUPS = [
  { group: '机械与物体打击', members: ['物体打击', '厂(场)内车辆致害', '道路(轨道)车辆致害', '机械致害', '起重致害'] },
  { group: '触电及灼烫', members: ['触电', '灼烫'] },
  { group: '坠落与坍塌', members: ['高处坠落', '跌落', '坍塌', '滑坡', '水害'] },
  { group: '淹溺', members: ['淹溺'] },
  { group: '火灾与爆炸', members: ['火灾', '容器爆炸', '管道爆炸', '可燃气体爆炸', '可燃液体蒸气爆炸', '粉尘爆炸', '民用爆炸物品爆炸', '烟花爆竹爆炸', '其他可燃固体爆炸', '高温熔融物爆炸'] },
  { group: '中毒与窒息', members: ['中毒', '窒息'] },
  { group: '泄漏', members: ['泄漏'] },
  { group: '其他', members: ['其他'] }
]

function groupNameOfCategory(label) {
  const found = GB6441_MAJOR_GROUPS.find((item) => item.members.includes(label))
  return found ? found.group : '其他'
}

function text(value) {
  return String(value ?? '').trim()
}

function number(value) {
  const parsed = Number(String(value ?? '').replace(/[,，]/g, ''))
  return Number.isFinite(parsed) ? parsed : 0
}

function positiveDimension(accident, primaryField, fallbackField) {
  const primary = number(accident?.[primaryField])
  return primary > 0 ? primary : number(accident?.[fallbackField])
}

function yearOf(accident) {
  const explicitYear = number(accident?.年 ?? accident?.年份)
  if (explicitYear >= 1900 && explicitYear <= 2200) return explicitYear

  const raw = text(accident?.时间 ?? accident?.发生时间)
  const match = raw.match(/(?:19|20)\d{2}/)
  return match ? Number(match[0]) : null
}

function gb6441MatrixTemplate() {
  const rows = GB6441_MAJOR_GROUPS.map((group) => group.group)
  const columns = ACCIDENT_GRADES.map((grade) => grade.label)
  const cells = rows.flatMap((row) =>
    columns.map((column) => ({
      row,
      column,
      count: 0,
      totalDeaths: 0,
      totalInjuries: 0,
      avgDeaths: 0,
      accidentIds: [],
      items: []
    }))
  )
  return { rows, columns, cells }
}

function fillGb6441MatrixCell(matrix, rowLabel, columnLabel, accidentSummary) {
  if (!matrix.rows.includes(rowLabel) || !matrix.columns.includes(columnLabel)) return null
  const cell = matrix.cells.find((item) => item.row === rowLabel && item.column === columnLabel)
  if (!cell) return null
  cell.count += 1
  cell.totalDeaths += number(accidentSummary?.deaths)
  cell.totalInjuries += number(accidentSummary?.injuries)
  if (accidentSummary?.id) cell.accidentIds.push(accidentSummary.id)
  cell.items.push(accidentSummary)
  return cell
}

function accimapLayerCount(accident) {
  const causeNums = Array.isArray(accident?.accimapCauses) ? accident.accimapCauses : []
  const levelIds = Array.isArray(accident?.accimapCauseRecords)
    ? accident.accimapCauseRecords.map((item) => Number(item?.levelId)).filter(Number.isFinite)
    : []
  return new Set(levelIds.length > 0 ? levelIds : causeNums).size
}

export function buildHistoricalRiskSummary(accidents = [], _filters = {}, meta = {}) {
  const items = Array.isArray(accidents) ? accidents : []
  const riskDistribution = ACCIDENT_GRADE_LEVELS.map(({ level, color }) => ({ level, color, count: 0, percentage: 0 }))
  const standardRiskDistribution = STANDARD_RISK_LEVELS.map(({ level, color }) => ({ level, color, count: 0, percentage: 0 }))
  const yearly = new Map()
  const riskMatrix = gb6441MatrixTemplate()
  let deaths = 0
  let injuries = 0
  let completeCount = 0
  let accidentGradeInferenceCount = 0

  const ranked = items.map((accident) => {
    const standardRiskScore = workbenchRisk.score(accident)
    const standardRiskLevel = workbenchRisk.level(standardRiskScore)
    const accidentGrade = inferAccidentGrade(accident)
    const accidentDistribution = riskDistribution.find((item) => item.level === accidentGrade.level)
    const standardDistribution = standardRiskDistribution.find((item) => item.level === standardRiskLevel)
    if (accidentDistribution) accidentDistribution.count += 1
    if (standardDistribution) standardDistribution.count += 1
    if (accidentGrade.inferred) accidentGradeInferenceCount += 1

    const year = yearOf(accident)
    if (year != null) {
      const current = yearly.get(year) || { year, count: 0, totalRiskScore: 0 }
      current.count += 1
      current.totalRiskScore += standardRiskScore
      yearly.set(year, current)
    }

    deaths += number(accident?.死亡人数)
    injuries += number(accident?.受伤人数)
    if (accimapLayerCount(accident) >= 4) completeCount += 1
    const accidentSummary = {
      id: text(accident?.id),
      accidentName: text(accident?.事故名称 ?? accident?.事故概况) || '未命名事故',
      accidentType: text(accident?.事故类型) || '未分类',
      riskScore: standardRiskScore,
      riskLevel: accidentGrade.level,
      standardRiskScore,
      standardRiskLevel,
      accidentGradeInferred: accidentGrade.inferred,
      accidentGradeBasis: accidentGrade.basis,
      deaths: number(accident?.死亡人数),
      injuries: number(accident?.受伤人数),
      accimapLayerCount: accimapLayerCount(accident)
    }

    const rowLabel = groupNameOfCategory(classifyAccidentCategory(accident).label)
    const columnLabel = accidentGrade.level
    fillGb6441MatrixCell(riskMatrix, rowLabel, columnLabel, accidentSummary)

    return accidentSummary
  })

  riskMatrix.cells.forEach((cell) => {
    cell.avgDeaths = cell.count > 0 ? Number((cell.totalDeaths / cell.count).toFixed(1)) : 0
  })

  const sampleCount = items.length
  riskDistribution.forEach((item) => {
    item.percentage = sampleCount > 0 ? Number((item.count / sampleCount * 100).toFixed(1)) : 0
  })
  standardRiskDistribution.forEach((item) => {
    item.percentage = sampleCount > 0 ? Number((item.count / sampleCount * 100).toFixed(1)) : 0
  })

  const yearlyTrend = [...yearly.values()]
    .sort((left, right) => left.year - right.year)
    .map((item) => ({
      ...item,
      averageRiskScore: Number((item.totalRiskScore / Math.max(1, item.count)).toFixed(1))
    }))

  ranked.sort((left, right) => right.riskScore - left.riskScore || left.id.localeCompare(right.id, 'zh-CN', { numeric: true }))

  return {
    sampleCount,
    deaths,
    injuries,
    riskDistribution,
    standardRiskDistribution,
    accidentGradeInferenceCount,
    yearlyTrend,
    riskMatrix,
    topAccidents: ranked.slice(0, 10),
    accimapCoverage: {
      sampleCount,
      completeCount,
      configuredLayerCount: ACCIMAP_LEVELS.length,
      completeRate: sampleCount > 0 ? Number((completeCount / sampleCount * 100).toFixed(1)) : 0
    },
    meta: {
      source: 'historical-accident-database',
      datasetSignature: text(meta.datasetSignature),
      algorithmVersion: text(meta.algorithmVersion) || WORKBENCH_ALGORITHM_VERSION,
      accidentGradeStandard: '国务院令第493号第三条',
      standardRiskMethod: 'GB 6441-2025 + 国务院令第493号'
    }
  }
}
