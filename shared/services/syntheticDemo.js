/**
 * 合成演示数据识别与出口保护。
 *
 * 合成演示记录只允许存在于独立的演示库（server/data/demo.sqlite），
 * 不允许通过正式快照回写（accidents.json）或 data:sync 进入正式数据链路。
 */

export const SYNTHETIC_DEMO_MARKER = '合成演示数据（全部内容虚构，非真实事故）'

export function isSyntheticDemoRecord(record) {
  if (!record || typeof record !== 'object') return false
  if (record.是否合成演示 === true) return true
  const marker = String(record.数据属性 ?? '').trim()
  return marker.includes('合成演示') || marker.includes('虚构演示')
}

export function listSyntheticDemoRecords(items = []) {
  return (Array.isArray(items) ? items : []).filter(isSyntheticDemoRecord)
}

export function assertNoSyntheticDemoRecords(items = [], context = '正式数据') {
  const records = listSyntheticDemoRecords(items)
  if (records.length > 0) {
    const error = new Error(`${context}包含 ${records.length} 条合成演示记录；合成演示数据不得进入正式快照或正式数据链路。`)
    error.code = 'SYNTHETIC_DEMO_FORBIDDEN'
    throw error
  }
}
