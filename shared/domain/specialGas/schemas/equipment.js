const ALLOWED_STATUS = new Set(['candidate', 'verified', 'research'])

export function validateEquipmentTemplate(record) {
  if (!record || typeof record !== 'object' || !String(record.id || '').trim() || !String(record.name || '').trim()) {
    const error = new Error('设备模板缺少 id 或 name')
    error.code = 'INVALID_EQUIPMENT_TEMPLATE'
    throw error
  }
  if (!ALLOWED_STATUS.has(record.status)) {
    const error = new Error(`设备模板状态无效: ${record.status}`)
    error.code = 'INVALID_EQUIPMENT_TEMPLATE'
    throw error
  }
  return Object.freeze({ ...record, barrierIds: [...(record.barrierIds || [])], references: [...(record.references || [])] })
}

