import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { assertNoHeuristicBackfill } from '../../../shared/services/heuristicBackfill.js'
import { assertNoSyntheticDemoRecords } from '../../../shared/services/syntheticDemo.js'

export const SNAPSHOT_EXPORT_CONFIRM = 'EXPORT_RUNTIME_SNAPSHOT'

function extractAccidentItems(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.items)) return payload.items
  if (Array.isArray(payload?.data)) return payload.data
  if (Array.isArray(payload?.accidents)) return payload.accidents
  return []
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function sortAccidents(items) {
  return [...items].sort((left, right) => {
    const leftId = Number(left?.id)
    const rightId = Number(right?.id)
    if (Number.isFinite(leftId) && Number.isFinite(rightId) && leftId !== rightId) return leftId - rightId
    return String(left?.id ?? '').localeCompare(String(right?.id ?? ''), 'zh-CN', { numeric: true })
  })
}

export function hashAccidentPayloads(items = []) {
  const canonical = sortAccidents(items).map((item) => stableStringify(item)).join('\n')
  return createHash('sha256').update(canonical).digest('hex')
}

export function readSnapshotItems(snapshotPath) {
  if (!snapshotPath || !existsSync(snapshotPath)) return []
  return extractAccidentItems(JSON.parse(readFileSync(snapshotPath, 'utf8')))
}

export function assertSafeSnapshotExportPath(targetPath) {
  const resolved = path.resolve(targetPath)
  const normalized = resolved.replaceAll('\\', '/').toLowerCase()
  if (normalized.includes('/public/data/')) {
    throw new Error('正式快照回写不能指向 public/data。请先回写 server/workspace/accidents.json，再执行 data:sync。')
  }
  if (path.basename(resolved).toLowerCase() !== 'accidents.json') {
    throw new Error('正式快照回写目标必须是 accidents.json。')
  }
  return resolved
}

export function buildSnapshotStatus({ accidents = [], snapshotPath }) {
  const runtimeItems = Array.isArray(accidents) ? accidents : []
  const snapshotItems = readSnapshotItems(snapshotPath)
  const runtimeHash = hashAccidentPayloads(runtimeItems)
  const snapshotHash = hashAccidentPayloads(snapshotItems)
  return {
    runtimeCount: runtimeItems.length,
    snapshotCount: snapshotItems.length,
    payloadMatch: runtimeItems.length === snapshotItems.length && runtimeHash === snapshotHash,
    runtimePayloadHash: runtimeHash,
    snapshotPayloadHash: snapshotHash,
    snapshotPath,
    nextStep: '回写成功后执行 npm.cmd run data:sync，使 public/data/accidents.json 与正式快照保持相同 payload。'
  }
}

export function exportRuntimeAccidentsToSnapshot({
  accidents = [],
  targetPath,
  sourceName = 'runtime-export',
  confirm
} = {}) {
  if (confirm !== SNAPSHOT_EXPORT_CONFIRM) {
    throw new Error(`回写正式快照需要显式确认 ${SNAPSHOT_EXPORT_CONFIRM}。普通档案修订不会自动改写 accidents.json。`)
  }

  const resolvedTarget = assertSafeSnapshotExportPath(targetPath)
  const items = sortAccidents(Array.isArray(accidents) ? accidents : [])
  if (items.length === 0) {
    throw new Error('运行库中没有可回写的事故记录。')
  }
  assertNoHeuristicBackfill(items, '运行库')
  assertNoSyntheticDemoRecords(items, '运行库')

  mkdirSync(path.dirname(resolvedTarget), { recursive: true })
  let backupPath = null
  if (existsSync(resolvedTarget)) {
    backupPath = `${resolvedTarget}.bak-${new Date().toISOString().replaceAll(':', '').replaceAll('.', '')}`
    copyFileSync(resolvedTarget, backupPath)
  }

  const payload = {
    sourceName,
    count: items.length,
    importedAt: new Date().toISOString(),
    items
  }
  writeFileSync(resolvedTarget, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')

  return {
    ok: true,
    count: items.length,
    targetPath: resolvedTarget,
    backupPath,
    payloadHash: hashAccidentPayloads(items),
    nextStep: '已回写正式快照。请再执行 npm.cmd run data:sync，把 server/workspace/accidents.json 同步到 public/data/accidents.json。不要把 public/data 中的启发式回填合并回正式库。'
  }
}
