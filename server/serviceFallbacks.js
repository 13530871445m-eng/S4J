import { parseEconomicLoss, toSafeNumber } from '../shared/utils/dataFormat.js'

const FIELD_YEAR = '年'
const FIELD_TIME = '时间'
const FIELD_DEATHS = '死亡人数'
const FIELD_INJURIES = '受伤人数'
const FIELD_LOSS = '经济损失'
const UNKNOWN_YEAR = '未知'

function levenshteinSimilarity(a, b) {
  if (a === b) return 1
  if (!a || !b) return 0

  const left = String(a)
  const right = String(b)
  const matrix = Array.from({ length: left.length + 1 }, () => new Array(right.length + 1).fill(0))

  for (let i = 0; i <= left.length; i++) matrix[i][0] = i
  for (let j = 0; j <= right.length; j++) matrix[0][j] = j

  for (let i = 1; i <= left.length; i++) {
    for (let j = 1; j <= right.length; j++) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      )
    }
  }

  return 1 - matrix[left.length][right.length] / Math.max(left.length, right.length)
}

function calculateTrendSeverityScore(accident = {}) {
  const deaths = toSafeNumber(accident[FIELD_DEATHS])
  const injuries = toSafeNumber(accident[FIELD_INJURIES])
  const loss = parseEconomicLoss(accident[FIELD_LOSS]) ?? 0

  let score = 20
  score += Math.min(40, deaths * 10)
  score += Math.min(20, injuries * 2)
  score += Math.min(20, Math.round(loss / 50))
  return Math.max(0, Math.min(100, score))
}

function toFiniteNumber(value, fallback = null) {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : fallback
}

function pickProjectionCount(item = {}) {
  const holt = toFiniteNumber(item.holtWintersCount)
  const arima = toFiniteNumber(item.arimaCount)
  const aicHolt = toFiniteNumber(item.aicHolt)
  const aicArima = toFiniteNumber(item.aicArima)

  if (holt != null && arima != null) {
    if (aicHolt != null && aicArima != null) {
      return Number((aicHolt <= aicArima ? holt : arima).toFixed(1))
    }
    return Number(((holt + arima) / 2).toFixed(1))
  }
  if (holt != null) return Number(holt.toFixed(1))
  if (arima != null) return Number(arima.toFixed(1))
  return null
}

export function buildSimilarityFallbackMatrix(rowsA = [], rowsB = []) {
  return rowsA.map((left) => rowsB.map((right) => {
    return Number(levenshteinSimilarity(String(left || ''), String(right || '')).toFixed(4))
  }))
}

export function buildTrendSeriesFromAccidents(accidents = []) {
  const yearMap = new Map()

  accidents.forEach((accident) => {
    const rawYear = accident?.[FIELD_YEAR]
    const rawTime = accident?.[FIELD_TIME]
    const year = String(rawYear || (rawTime ? String(rawTime).slice(0, 4) : '')).trim()
    if (!year || year === UNKNOWN_YEAR) {
      return
    }

    if (!yearMap.has(year)) {
      yearMap.set(year, { count: 0, totalSeverity: 0 })
    }

    const entry = yearMap.get(year)
    entry.count += 1
    entry.totalSeverity += calculateTrendSeverityScore(accident)
  })

  return [...yearMap.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([year, entry]) => ({
      year,
      count: entry.count,
      avgSeverity: Math.round(entry.totalSeverity / Math.max(1, entry.count))
    }))
}

export function buildTrendForecastResponse({
  accidents = [],
  years = [],
  counts = [],
  steps = 3,
  serviceResult = null
} = {}) {
  const baseSeries = accidents.length > 0
    ? buildTrendSeriesFromAccidents(accidents)
    : years.map((year, index) => ({
        year: String(year),
        count: toFiniteNumber(counts[index], 0) ?? 0,
        avgSeverity: null
      }))

  const numericYears = baseSeries
    .map((item) => toFiniteNumber(item.year))
    .filter((value) => value != null)
  const lastYear = numericYears.length > 0 ? Math.max(...numericYears) : null
  const lastSeverity = baseSeries.length > 0 ? baseSeries[baseSeries.length - 1].avgSeverity ?? null : null
  const holt = Array.isArray(serviceResult?.holt_winters) ? serviceResult.holt_winters : []
  const arima = Array.isArray(serviceResult?.arima) ? serviceResult.arima : []
  const sma = Array.isArray(serviceResult?.sma) ? serviceResult.sma : []
  const trendMethod = serviceResult?.trend_method || null
  const degraded = Boolean(serviceResult?.degraded) || serviceResult?.status === 'degraded' || trendMethod === 'sma_fallback'
  const projectionLength = Math.max(steps, holt.length, arima.length, sma.length)

  const projections = lastYear == null
    ? []
    : Array.from({ length: projectionLength }, (_, index) => {
        const holtCount = toFiniteNumber(holt[index])
        const arimaCount = toFiniteNumber(arima[index])
        const smaCount = toFiniteNumber(sma[index])
        const entry = {
          year: String(lastYear + index + 1),
          holtWintersCount: holtCount,
          arimaCount,
          smaCount,
          avgSeverity: lastSeverity,
          count: null
        }

        entry.count = pickProjectionCount({
          ...entry,
          aicHolt: serviceResult?.aic_holt,
          aicArima: serviceResult?.aic_arima
        })
        if (entry.count == null && smaCount != null) entry.count = Number(smaCount.toFixed(1))

        return entry
      })

  return {
    forecast: baseSeries,
    projections,
    holt_winters: holt,
    arima,
    sma,
    trend_method: trendMethod,
    degraded,
    note: serviceResult?.note || null,
    aic_holt: toFiniteNumber(serviceResult?.aic_holt),
    aic_arima: toFiniteNumber(serviceResult?.aic_arima),
    inputCount: baseSeries.length
  }
}

export function buildPythonImportCheckScript(requiredModules = []) {
  const probeSource = {
    pgmpy: 'import pgmpy',
    statsmodels: 'import pandas\nfrom statsmodels.tsa.holtwinters import ExponentialSmoothing\nfrom statsmodels.tsa.arima.model import ARIMA',
    sentence_transformers: 'from sentence_transformers import SentenceTransformer, util',
    torch_geometric: 'import torch_geometric',
    pyswarm: 'import pyswarm'
  }

  return [
    'import importlib, json',
    `required = ${JSON.stringify(requiredModules)}`,
    `probe_source = ${JSON.stringify(probeSource)}`,
    'modules = {}',
    'errors = {}',
    'for name in required:',
    '    try:',
    '        source = probe_source.get(name)',
    '        if source:',
    '            exec(source, {})',
    '        else:',
    '            importlib.import_module(name)',
    '        modules[name] = True',
    '    except Exception as exc:',
    '        modules[name] = False',
    "        errors[name] = f'{type(exc).__name__}: {exc}'",
    'missing = [name for name, ok in modules.items() if not ok]',
    "print(json.dumps({'modules': modules, 'missing': missing, 'errors': errors}, ensure_ascii=False))"
  ].join('\n')
}
