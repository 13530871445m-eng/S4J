import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CLASSIC_SPECIAL_GAS_ACCIDENTS } from '../shared/domain/specialGas/classicAccidents.js'
import { extractAccidentItems, syncAccidentSnapshot } from './sync-accident-snapshot.mjs'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const workspacePath = path.join(rootDir, 'server', 'workspace', 'accidents.json')

function toSnapshotRecord(item) {
  const { classicKey, sourceRefs, notes, verificationStatus, sourceDomain, ...record } = item
  return record
}

export function importClassicSpecialGasAccidents({ sync = true } = {}) {
  const payload = JSON.parse(readFileSync(workspacePath, 'utf8'))
  const items = extractAccidentItems(payload)
  const byId = new Map(items.map((item) => [Number(item.id), item]))
  let inserted = 0
  let unchanged = 0
  for (const accident of CLASSIC_SPECIAL_GAS_ACCIDENTS) {
    const id = Number(accident.id)
    if (byId.has(id)) {
      unchanged += 1
      continue
    }
    const record = toSnapshotRecord(accident)
    items.push(record)
    byId.set(id, record)
    inserted += 1
  }
  items.sort((left, right) => Number(left.id) - Number(right.id))
  const nextPayload = Array.isArray(payload)
    ? items
    : {
      ...payload,
      count: items.length,
      importedAt: new Date().toISOString(),
      items
    }
  writeFileSync(workspacePath, `${JSON.stringify(nextPayload, null, 2)}\n`, 'utf8')
  const syncResult = sync ? syncAccidentSnapshot(rootDir) : null
  return { inserted, unchanged, count: items.length, syncResult }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const result = importClassicSpecialGasAccidents({ sync: !process.argv.includes('--no-sync') })
  console.log(JSON.stringify(result, null, 2))
}
