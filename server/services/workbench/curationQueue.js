import { classifyAccidentCategory } from '../../../shared/config/gb6441Categories.js'
import { countAccimapLayers } from '../../../shared/services/accimapCoverage.js'

export const CURATION_QUEUE_REASONS = Object.freeze({
  missingLayers: 'missing-layers',
  missingIndirect: 'missing-indirect',
  gbOther: 'gb-other'
})

const REASON_LABELS = Object.freeze({
  [CURATION_QUEUE_REASONS.missingLayers]: '缺少四层 AcciMap 覆盖',
  [CURATION_QUEUE_REASONS.missingIndirect]: '缺少间接原因',
  [CURATION_QUEUE_REASONS.gbOther]: 'GB 6441 归入其他，需人工裁定'
})

function text(value) {
  return String(value ?? '').trim()
}

function normalizeReasonFilter(value) {
  const reason = text(value)
  return Object.values(CURATION_QUEUE_REASONS).includes(reason) ? reason : ''
}

function reasonKeysOf(accident) {
  const keys = []
  if (countAccimapLayers(accident) < 4) keys.push(CURATION_QUEUE_REASONS.missingLayers)
  if (!text(accident?.['间接原因'])) keys.push(CURATION_QUEUE_REASONS.missingIndirect)
  const category = classifyAccidentCategory(accident)
  if (category?.label === '其他' || category?.code === 'WSA10099') {
    keys.push(CURATION_QUEUE_REASONS.gbOther)
  }
  return { keys, category }
}

export function buildCurationQueue(accidents = [], query = {}) {
  const items = []
  const sample = Array.isArray(accidents) ? accidents : []
  const reasonFilter = normalizeReasonFilter(query.reason)
  let completeLayerCount = 0
  let missingLayerCount = 0
  let missingIndirectCount = 0
  let gbOtherCount = 0

  for (const accident of sample) {
    const layerCount = countAccimapLayers(accident)
    const { keys, category } = reasonKeysOf(accident)
    if (layerCount >= 4) completeLayerCount += 1
    if (keys.includes(CURATION_QUEUE_REASONS.missingLayers)) missingLayerCount += 1
    if (keys.includes(CURATION_QUEUE_REASONS.missingIndirect)) missingIndirectCount += 1
    if (keys.includes(CURATION_QUEUE_REASONS.gbOther)) gbOtherCount += 1
    if (!keys.length) continue
    if (reasonFilter && !keys.includes(reasonFilter)) continue
    items.push({
      id: String(accident?.id ?? ''),
      accidentName: text(accident?.['事故名称']) || '未命名事故',
      accidentType: text(accident?.['事故类型']) || '未分类',
      categoryLabel: category?.label || '其他',
      layerCount,
      sourceUrl: text(accident?.['网址']),
      reasonKeys: keys,
      reasons: keys.map((key) => REASON_LABELS[key])
    })
  }

  const sampleCount = sample.length
  const queuedCount = sample.filter((accident) => reasonKeysOf(accident).keys.length > 0).length

  return {
    total: items.length,
    items,
    progress: {
      sampleCount,
      queuedCount,
      completeLayerCount,
      missingLayerCount,
      missingIndirectCount,
      gbOtherCount,
      completeLayerRate: sampleCount > 0 ? Number((completeLayerCount / sampleCount * 100).toFixed(1)) : 0
    },
    filter: reasonFilter || 'all'
  }
}
