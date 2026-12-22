export const HEURISTIC_BACKFILL_PREFIX = 'heuristic'

export function heuristicBackfillSource(item) {
  return String(item?._backfillSource ?? '').trim()
}

export function isHeuristicBackfillRecord(item) {
  return heuristicBackfillSource(item).toLowerCase().startsWith(HEURISTIC_BACKFILL_PREFIX)
}

export function listHeuristicBackfillRecords(items = []) {
  return (Array.isArray(items) ? items : []).filter(isHeuristicBackfillRecord)
}

export function assertNoHeuristicBackfill(items = [], label = '事故记录') {
  const hits = listHeuristicBackfillRecords(items)
  if (hits.length === 0) return
  const sampleIds = hits.slice(0, 5).map((item) => String(item?.id ?? '')).filter(Boolean)
  throw new Error(
    `${label}含有 ${hits.length} 条启发式回填记录（_backfillSource），不能写入正式快照或运行库。示例 ID：${sampleIds.join(', ') || '未知'}`
  )
}
