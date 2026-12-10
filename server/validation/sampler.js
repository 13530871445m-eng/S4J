import { createHash } from 'node:crypto'

const MISSING_VALUES = new Set(['', '/', '-', '无', '暂无', '未知', '不详', '仍在调查', '正在调查', '待调查'])

function normalize(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, '')
}

function stableHash(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

function accidentId(accident) {
  const value = accident?.id ?? accident?.external_id ?? accident?.事故ID
  if (value == null || String(value).trim() === '') throw new Error('事故记录缺少唯一 ID。')
  return String(value)
}

function field(accident, ...keys) {
  for (const key of keys) {
    if (accident?.[key] != null) return accident[key]
  }
  return ''
}

function isMissing(value) {
  return MISSING_VALUES.has(String(value ?? '').trim())
}

export function buildDuplicateGroup(accident = {}) {
  const id = (() => {
    try { return accidentId(accident) } catch { return '' }
  })()
  const parts = [
    normalize(field(accident, '事故名称', 'accidentName', 'name')),
    normalize(field(accident, '时间', 'date', '事故日期')),
    normalize(field(accident, '涉事单位', 'involvedUnit', 'company'))
  ]
  const meaningful = parts.some(Boolean) ? parts : [id]
  return stableHash(meaningful.join('|'))
}

function percentile(values, ratio) {
  if (values.length === 0) return 0
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1))]
}

function consequenceCount(accident) {
  let count = 0
  if (Number(field(accident, '死亡人数', 'deaths')) > 0) count += 1
  if (Number(field(accident, '受伤人数', 'injuries')) > 0) count += 1
  if (!isMissing(field(accident, '经济损失', 'economicLoss'))) count += 1
  const text = String(field(accident, '事故名称', 'accidentName'))
  if (/污染|环境|停产|疏散/.test(text)) count += 1
  return count
}

function scoreDifficulty(accident, longTextThreshold) {
  const reasons = []
  if (isMissing(field(accident, '工艺设备', 'processEquip', 'equipment'))) reasons.push('missing-equipment')
  if (isMissing(field(accident, '直接原因', 'directCause'))) reasons.push('missing-direct-cause')
  if (isMissing(field(accident, '间接原因', 'indirectCause'))) reasons.push('missing-indirect-cause')
  const type = String(field(accident, '事故类型', 'accidentType'))
  if (/[\/、,+＋]|(?:及|与|并发|伴随)/.test(type)) reasons.push('combined-accident-type')
  const textLength = [
    field(accident, '事故名称', 'accidentName'),
    field(accident, '直接原因', 'directCause'),
    field(accident, '间接原因', 'indirectCause')
  ].join('').length
  if (textLength > longTextThreshold) reasons.push('long-text-p90')
  if (consequenceCount(accident) > 1) reasons.push('multiple-consequence-types')
  return { score: reasons.length, reasons, textLength }
}

function distribution(cases, key) {
  const result = {}
  for (const item of cases) result[item[key]] = (result[item[key]] || 0) + 1
  return Object.fromEntries(Object.entries(result).sort(([left], [right]) => left.localeCompare(right, 'zh-CN')))
}

export function selectValidationCases(accidents, options = {}) {
  const seed = Number(options.seed ?? 20260713)
  const total = Number(options.total ?? 120)
  const difficultCount = Number(options.difficult ?? 24)
  const calibrationCount = Number(options.calibration ?? 40)
  const datasetSignature = String(options.datasetSignature || '')
  if (!Array.isArray(accidents)) throw new TypeError('事故数据必须是数组。')
  if (!Number.isInteger(total) || total <= 0 || !Number.isInteger(difficultCount) || difficultCount < 0 || difficultCount > total) {
    throw new Error('抽样数量配置无效。')
  }
  if (!Number.isInteger(calibrationCount) || calibrationCount <= 0 || calibrationCount >= total) {
    throw new Error('校准集数量配置无效。')
  }

  const grouped = new Map()
  for (const accident of accidents) {
    const id = accidentId(accident)
    const duplicateGroup = buildDuplicateGroup(accident)
    const current = grouped.get(duplicateGroup)
    const candidate = { accident, id, duplicateGroup, dedupeOrder: stableHash(`${seed}:dedupe:${id}`) }
    if (!current || candidate.dedupeOrder < current.dedupeOrder) grouped.set(duplicateGroup, candidate)
  }
  const unique = [...grouped.values()]
  if (unique.length < total) {
    throw new Error(`至少需要 ${total} 条唯一事故，当前仅 ${unique.length} 条。`)
  }

  const textLengths = unique.map(({ accident }) => [
    field(accident, '事故名称', 'accidentName'),
    field(accident, '直接原因', 'directCause'),
    field(accident, '间接原因', 'indirectCause')
  ].join('').length)
  const longTextThreshold = percentile(textLengths, 0.9)
  const enriched = unique.map((item) => {
    const difficulty = scoreDifficulty(item.accident, longTextThreshold)
    return {
      ...item,
      accidentType: String(field(item.accident, '事故类型', 'accidentType') || '未分类').trim() || '未分类',
      difficultyScore: difficulty.score,
      difficultyReasons: difficulty.reasons,
      difficultyOrder: stableHash(`${seed}:difficult:${item.id}`),
      regularOrder: stableHash(`${seed}:regular:${item.id}`)
    }
  })

  const difficultEligible = enriched
    .filter((item) => item.difficultyScore > 0)
    .sort((left, right) => right.difficultyScore - left.difficultyScore || left.difficultyOrder.localeCompare(right.difficultyOrder))
  if (difficultEligible.length < difficultCount) {
    throw new Error(`至少需要 ${difficultCount} 条符合规则的困难案例，当前仅 ${difficultEligible.length} 条。`)
  }
  const difficultSelected = difficultEligible.slice(0, difficultCount)
  const selectedIds = new Set(difficultSelected.map((item) => item.id))
  const regularNeeded = total - difficultCount
  const regularPool = enriched.filter((item) => !selectedIds.has(item.id))

  const availableByType = new Map()
  for (const item of enriched) availableByType.set(item.accidentType, (availableByType.get(item.accidentType) || 0) + 1)
  const selectedByType = new Map()
  for (const item of difficultSelected) selectedByType.set(item.accidentType, (selectedByType.get(item.accidentType) || 0) + 1)
  const regularSelected = []
  const regularSelectedIds = new Set()
  const majorTypes = [...availableByType.entries()]
    .filter(([, count]) => count >= 8)
    .map(([type]) => type)
    .sort((left, right) => left.localeCompare(right, 'zh-CN'))

  for (const type of majorTypes) {
    const required = Math.max(0, 8 - (selectedByType.get(type) || 0))
    const candidates = regularPool
      .filter((item) => item.accidentType === type && !regularSelectedIds.has(item.id))
      .sort((left, right) => left.regularOrder.localeCompare(right.regularOrder))
    if (candidates.length < required) throw new Error(`主要事故类型“${type}”不足以达到 8 条代表性案例。`)
    for (const item of candidates.slice(0, required)) {
      regularSelected.push(item)
      regularSelectedIds.add(item.id)
      selectedByType.set(type, (selectedByType.get(type) || 0) + 1)
    }
  }
  if (regularSelected.length > regularNeeded) throw new Error('主要事故类型最低配额超过常规样本容量。')

  const remainingByType = new Map()
  for (const item of regularPool) {
    if (regularSelectedIds.has(item.id)) continue
    if (!remainingByType.has(item.accidentType)) remainingByType.set(item.accidentType, [])
    remainingByType.get(item.accidentType).push(item)
  }
  for (const values of remainingByType.values()) values.sort((left, right) => left.regularOrder.localeCompare(right.regularOrder))

  while (regularSelected.length < regularNeeded) {
    const choices = [...remainingByType.entries()].filter(([, values]) => values.length > 0)
    if (choices.length === 0) throw new Error(`无法补足 ${regularNeeded} 条常规案例。`)
    choices.sort(([leftType], [rightType]) => {
      const leftRatio = ((selectedByType.get(leftType) || 0) + 1) / availableByType.get(leftType)
      const rightRatio = ((selectedByType.get(rightType) || 0) + 1) / availableByType.get(rightType)
      return leftRatio - rightRatio || stableHash(`${seed}:type:${leftType}`).localeCompare(stableHash(`${seed}:type:${rightType}`))
    })
    const [type, values] = choices[0]
    const item = values.shift()
    regularSelected.push(item)
    regularSelectedIds.add(item.id)
    selectedByType.set(type, (selectedByType.get(type) || 0) + 1)
  }

  const combined = [
    ...difficultSelected.map((item) => ({ ...item, difficulty: 'difficult' })),
    ...regularSelected.map((item) => ({ ...item, difficulty: 'regular' }))
  ].sort((left, right) => stableHash(`${seed}:selection:${left.id}`).localeCompare(stableHash(`${seed}:selection:${right.id}`)))

  const cases = combined.map((item, index) => ({
    caseId: item.id,
    accidentId: item.id,
    accidentType: item.accidentType,
    duplicateGroup: item.duplicateGroup,
    difficulty: item.difficulty,
    difficultyScore: item.difficultyScore,
    difficultyReasons: [...item.difficultyReasons],
    partition: index < calibrationCount ? 'calibration' : 'test',
    selectionOrder: index + 1,
    accident: item.accident
  }))
  const selectionHash = stableHash(JSON.stringify(cases.map((item) => ({
    caseId: item.caseId,
    duplicateGroup: item.duplicateGroup,
    difficulty: item.difficulty,
    partition: item.partition,
    selectionOrder: item.selectionOrder
  }))))
  const manifest = {
    version: 1,
    seed,
    total,
    difficult: difficultCount,
    regular: regularNeeded,
    calibration: calibrationCount,
    test: total - calibrationCount,
    datasetSignature,
    uniqueAccidentCount: unique.length,
    duplicateGroupsRemoved: accidents.length - unique.length,
    longTextThreshold,
    selectionHash,
    accidentTypeDistribution: distribution(cases, 'accidentType'),
    difficultyDistribution: distribution(cases, 'difficulty'),
    partitionDistribution: distribution(cases, 'partition')
  }
  return { manifest, cases }
}

export { normalize as normalizeValidationText, stableHash as validationStableHash }
