import { SOURCE_LEVEL } from '../../../shared/config/workbenchTrust.js'

export function createSourceRegistry(records = []) {
  const byId = new Map()

  for (const input of records) {
    const id = String(input?.id ?? '').trim()
    const title = String(input?.title ?? '').trim()
    const level = String(input?.level ?? '').trim()
    if (!id) throw new Error('SourceRecord.id is required')
    if (!title) throw new Error(`SourceRecord.title is required: ${id}`)
    if (!Object.values(SOURCE_LEVEL).includes(level)) {
      throw new Error(`SourceRecord.level is invalid: ${id}`)
    }
    if (byId.has(id)) throw new Error(`来源标识重复：${id}`)
    byId.set(id, Object.freeze({ ...input, id, title, level }))
  }

  return Object.freeze({
    get(id) {
      return byId.get(String(id)) || null
    },
    require(id) {
      const record = byId.get(String(id))
      if (!record) throw new Error(`未登记来源：${id}`)
      return record
    },
    list() {
      return [...byId.values()]
    }
  })
}
