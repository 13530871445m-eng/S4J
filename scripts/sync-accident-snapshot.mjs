import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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

  mkdirSync(path.dirname(targetPath), { recursive: true })
  writeFileSync(targetPath, `${JSON.stringify(items, null, 2)}\n`, 'utf8')
  return { sourcePath, targetPath, count: items.length }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const result = syncAccidentSnapshot()
  console.log(`Synced ${result.count} accidents to ${path.relative(process.cwd(), result.targetPath)}`)
}
