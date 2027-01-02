import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { listHeuristicBackfillRecords } from '../shared/services/heuristicBackfill.js'
import { listSyntheticDemoRecords } from '../shared/services/syntheticDemo.js'

export function extractAccidentItems(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.items)) return payload.items
  if (Array.isArray(payload?.data)) return payload.data
  if (Array.isArray(payload?.accidents)) return payload.accidents
  return []
}

export function syncAccidentSnapshot(rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')) {
  const sourcePath = path.join(rootDir, 'server', 'workspace', 'accidents.json')
  const targetPath = path.join(rootDir, 'public', 'data', 'accidents.json')
  const payload = JSON.parse(readFileSync(sourcePath, 'utf8'))
  const items = extractAccidentItems(payload)
  if (items.length === 0) throw new Error(`No accident items found in ${sourcePath}`)

  const officialBackfill = listHeuristicBackfillRecords(items)
  if (officialBackfill.length > 0) {
    throw new Error(`Official snapshot contains ${officialBackfill.length} heuristic backfill records; refuse to sync`)
  }
  const syntheticDemo = listSyntheticDemoRecords(items)
  if (syntheticDemo.length > 0) {
    throw new Error(`Official snapshot contains ${syntheticDemo.length} synthetic demo records; refuse to sync synthetic demo data`)
  }

  let publicHeuristicBackfillCount = 0
  if (existsSync(targetPath)) {
    const publicItems = extractAccidentItems(JSON.parse(readFileSync(targetPath, 'utf8')))
    publicHeuristicBackfillCount = listHeuristicBackfillRecords(publicItems).length
  }

  mkdirSync(path.dirname(targetPath), { recursive: true })
  writeFileSync(targetPath, `${JSON.stringify(items, null, 2)}\n`, 'utf8')
  return { sourcePath, targetPath, count: items.length, publicHeuristicBackfillCount }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const result = syncAccidentSnapshot()
  if (result.publicHeuristicBackfillCount > 0) {
    console.warn(`Public snapshot previously contained ${result.publicHeuristicBackfillCount} non-authoritative heuristic backfill records; they were replaced by the official workspace snapshot and were not merged into server/workspace/accidents.json.`)
  }
  console.log(`Synced ${result.count} accidents to ${path.relative(process.cwd(), result.targetPath)}`)
  console.log('data:sync copies the official snapshot to public/data. It does not import public heuristic backfill into the runtime DB.')
}
