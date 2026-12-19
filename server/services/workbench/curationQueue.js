import { classifyAccidentCategory } from '../../../shared/config/gb6441Categories.js'

function text(value) {
  return String(value ?? '').trim()
}

function hasCauses(accident) {
  return Array.isArray(accident?.accimapCauses) && accident.accimapCauses.length > 0
}

export function buildCurationQueue(accidents = []) {
  const items = []
  for (const accident of Array.isArray(accidents) ? accidents : []) {
    const reasons = []
    if (!hasCauses(accident)) reasons.push('缺少 AcciMap 编码')
    if (!text(accident?.['间接原因'])) reasons.push('缺少间接原因')
    const category = classifyAccidentCategory(accident)
    if (category?.label === '其他' || category?.code === 'WSA10099') {
      reasons.push('GB 6441 归入其他，需人工裁定')
    }
    if (!reasons.length) continue
    items.push({
      id: String(accident?.id ?? ''),
      accidentName: text(accident?.['事故名称']) || '未命名事故',
      accidentType: text(accident?.['事故类型']) || '未分类',
      categoryLabel: category?.label || '其他',
      reasons
    })
  }
  return {
    total: items.length,
    items
  }
}
