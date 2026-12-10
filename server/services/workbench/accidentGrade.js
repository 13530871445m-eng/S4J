const GRADE_DEFINITIONS = [
  { level: '一般事故', rank: 1, color: '#eab308' },
  { level: '较大事故', rank: 2, color: '#f97316' },
  { level: '重大事故', rank: 3, color: '#ef4444' },
  { level: '特别重大事故', rank: 4, color: '#991b1b' }
]

const DESCRIPTION_FIELDS = [
  '事故名称',
  '事故概况',
  '事故经过',
  '事故描述',
  '事故摘要',
  '事故情况',
  '事故简介',
  '事故详情'
]

const COUNT_TOKEN = '(?:\\d+(?:\\.\\d+)?|[零〇一二两三四五六七八九十百千万]+)'

function text(value) {
  return String(value ?? '').trim()
}

function parseChineseCount(value) {
  const raw = text(value)
  if (!raw) return null
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Number(raw)

  const digits = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
  const units = { 十: 10, 百: 100, 千: 1000, 万: 10000 }
  let total = 0
  let section = 0
  let current = 0
  let parsed = false

  for (const char of raw) {
    if (Object.hasOwn(digits, char)) {
      current = digits[char]
      parsed = true
      continue
    }
    if (Object.hasOwn(units, char)) {
      parsed = true
      const unit = units[char]
      if (unit >= 10000) {
        section += current
        total += section * unit
        section = 0
      } else {
        section += (current || 1) * unit
      }
      current = 0
      continue
    }
    return null
  }

  return parsed ? total + section + current : null
}

function numericValue(value) {
  const raw = text(value).replace(/[,，]/g, '')
  if (!raw) return null
  const match = raw.match(/-?\d+(?:\.\d+)?/)
  if (match) return Number(match[0])
  return parseChineseCount(raw)
}

function readNumberField(accident, fields) {
  for (const field of fields) {
    const raw = accident?.[field]
    if (raw === null || raw === undefined || text(raw) === '') continue
    const value = numericValue(raw)
    if (value !== null && Number.isFinite(value)) return { value, field }
  }
  return { value: null, field: '' }
}

function parseEconomicLoss(value) {
  if (value === null || value === undefined || text(value) === '') return null
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { value: value * 10_000, unit: '万元（数据库字段默认单位）' }
  }

  const raw = text(value).replace(/[,，]/g, '')
  const match = raw.match(/(-?\d+(?:\.\d+)?)\s*(亿元|亿|万元|万|元)?/)
  if (!match) return null

  const amount = Number(match[1])
  if (!Number.isFinite(amount)) return null
  const unit = match[2] || '万元（数据库字段默认单位）'
  const multiplier = unit.startsWith('亿') ? 100_000_000 : unit.startsWith('万') ? 10_000 : 1
  return { value: amount * multiplier, unit }
}

function readEconomicLossField(accident) {
  for (const field of ['直接经济损失', '经济损失', '经济损失金额']) {
    const parsed = parseEconomicLoss(accident?.[field])
    if (parsed) return { ...parsed, field }
  }
  return { value: null, field: '', unit: '' }
}

function descriptionOf(accident) {
  return DESCRIPTION_FIELDS
    .map((field) => text(accident?.[field]))
    .filter(Boolean)
    .join('；')
}

function extractCounts(description, patterns) {
  const values = []
  for (const pattern of patterns) {
    for (const match of description.matchAll(pattern)) {
      const value = parseChineseCount(match[1])
      if (value !== null && Number.isFinite(value)) values.push(value)
    }
  }
  return values.length ? Math.max(...values) : null
}

function extractDescriptionMetrics(description) {
  if (!description) return { deaths: null, seriousInjuries: null, directEconomicLossYuan: null, lossUnit: '' }

  const deaths = extractCounts(description, [
    new RegExp(`(${COUNT_TOKEN})\\s*(?:名|人)?\\s*(?:[^\\d零〇一二两三四五六七八九十百千万，,。；;]{0,12})?(?:死亡|遇难|身亡|丧生)`, 'g'),
    new RegExp(`(?:死亡|遇难|身亡|丧生)\\s*[：:]?\\s*(${COUNT_TOKEN})\\s*(?:名|人)?`, 'g')
  ])

  const seriousInjuries = extractCounts(description, [
    new RegExp(`(${COUNT_TOKEN})\\s*(?:名|人)?\\s*(?:[^\\d零〇一二两三四五六七八九十百千万，,。；;]{0,12})?(?:重伤|重度烧伤|重度灼伤)`, 'g'),
    new RegExp(`(?:重伤|重度烧伤|重度灼伤)\\s*[：:]?\\s*(${COUNT_TOKEN})\\s*(?:名|人)?`, 'g')
  ])

  const lossMatches = [...description.matchAll(/(?:直接)?经济损失[^\d]{0,12}(\d[\d,]*(?:\.\d+)?)\s*(亿元|亿|万元|万|元)/g)]
  const losses = lossMatches
    .map((match) => {
      const amount = Number(match[1].replace(/,/g, ''))
      const multiplier = match[2].startsWith('亿') ? 100_000_000 : match[2].startsWith('万') ? 10_000 : 1
      return { value: amount * multiplier, unit: match[2] }
    })
    .filter((item) => Number.isFinite(item.value))
  const loss = losses.length ? losses.reduce((max, item) => item.value > max.value ? item : max) : null

  return {
    deaths,
    seriousInjuries,
    directEconomicLossYuan: loss?.value ?? null,
    lossUnit: loss?.unit || ''
  }
}

function explicitGradeOf(accident) {
  for (const field of ['事故等级', '事故级别', '是否为危险化学品']) {
    const raw = text(accident?.[field])
    if (!raw) continue
    if (raw.includes('特别重大') || raw.includes('特大')) return { level: '特别重大事故', field, raw }
    if (raw.includes('重大')) return { level: '重大事故', field, raw }
    if (raw.includes('较大')) return { level: '较大事故', field, raw }
    if (raw.includes('一般')) return { level: '一般事故', field, raw }
  }
  return null
}

function gradeByMetrics(metrics) {
  let rank = 1
  if (metrics.deaths >= 30 || metrics.seriousInjuries >= 100 || metrics.directEconomicLossYuan >= 100_000_000) rank = 4
  else if (metrics.deaths >= 10 || metrics.seriousInjuries >= 50 || metrics.directEconomicLossYuan >= 50_000_000) rank = 3
  else if (metrics.deaths >= 3 || metrics.seriousInjuries >= 10 || metrics.directEconomicLossYuan >= 10_000_000) rank = 2
  return GRADE_DEFINITIONS.find((item) => item.rank === rank)
}

function resultFor(definition, { inferred, basis, metrics }) {
  return {
    level: definition.level,
    color: definition.color,
    rank: definition.rank,
    inferred,
    basis,
    metrics
  }
}

function lossBasisText(field, value, unit) {
  const unitText = unit === '万元（数据库字段默认单位）' ? '数据库默认单位：万元' : unit
  return `${field}：${value}元（${unitText}）`
}

export function inferAccidentGrade(accident = {}) {
  const directDeaths = readNumberField(accident, ['死亡人数', '死亡', '死亡人员'])
  const directSeriousInjuries = readNumberField(accident, ['重伤人数', '重伤', '重伤人员', '重度烧伤人数'])
  const directLoss = readEconomicLossField(accident)
  const description = descriptionOf(accident)
  const described = extractDescriptionMetrics(description)

  const useDescribedDeaths = described.deaths !== null && (directDeaths.value === null || directDeaths.value === 0)
  const useDescribedInjuries = described.seriousInjuries !== null && (directSeriousInjuries.value === null || directSeriousInjuries.value === 0)
  const useDescribedLoss = described.directEconomicLossYuan !== null && (directLoss.value === null || directLoss.value === 0)

  const metrics = {
    deaths: useDescribedDeaths ? described.deaths : directDeaths.value,
    seriousInjuries: useDescribedInjuries ? described.seriousInjuries : directSeriousInjuries.value,
    directEconomicLossYuan: useDescribedLoss ? described.directEconomicLossYuan : directLoss.value
  }

  const basis = []
  if (metrics.deaths !== null) basis.push(useDescribedDeaths ? `事故描述提取死亡人数：${metrics.deaths}` : `${directDeaths.field}：${metrics.deaths}`)
  if (metrics.seriousInjuries !== null) basis.push(useDescribedInjuries ? `事故描述提取重伤人数：${metrics.seriousInjuries}` : `${directSeriousInjuries.field}：${metrics.seriousInjuries}`)
  if (metrics.directEconomicLossYuan !== null) {
    const source = useDescribedLoss
      ? lossBasisText('事故描述提取直接经济损失', metrics.directEconomicLossYuan, described.lossUnit)
      : lossBasisText(directLoss.field, metrics.directEconomicLossYuan, directLoss.unit)
    basis.push(source)
  }

  const hasStatutoryMetric = Object.values(metrics).some((value) => value !== null)
  if (hasStatutoryMetric) {
    return resultFor(gradeByMetrics(metrics), {
      inferred: useDescribedDeaths || useDescribedInjuries || useDescribedLoss,
      basis: basis.join('；'),
      metrics
    })
  }

  const explicit = explicitGradeOf(accident)
  if (explicit) {
    return resultFor(GRADE_DEFINITIONS.find((item) => item.level === explicit.level), {
      inferred: false,
      basis: `${explicit.field}字段：${explicit.raw}`,
      metrics
    })
  }

  return resultFor(GRADE_DEFINITIONS[0], {
    inferred: true,
    basis: '缺少法定指标，按一般事故下限推测',
    metrics
  })
}
