const ALLOWED_STATUS = new Set(['candidate', 'verified', 'research'])

export function validateMaterialRecord(record) {
  if (!record || typeof record !== 'object' || !String(record.id || '').trim() || !String(record.name || '').trim()) {
    const error = new Error('物质目录记录缺少 id 或 name')
    error.code = 'INVALID_MATERIAL_RECORD'
    throw error
  }
  if (!ALLOWED_STATUS.has(record.status)) {
    const error = new Error(`物质目录状态无效: ${record.status}`)
    error.code = 'INVALID_MATERIAL_RECORD'
    throw error
  }
  if (!Array.isArray(record.references)) {
    const error = new Error('物质目录 references 必须是数组')
    error.code = 'INVALID_MATERIAL_RECORD'
    throw error
  }
  return Object.freeze({ ...record, references: [...record.references], properties: { ...(record.properties || {}) } })
}

