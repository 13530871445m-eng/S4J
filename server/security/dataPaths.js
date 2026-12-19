import { existsSync, statSync } from 'node:fs'
import path from 'node:path'

const FORBIDDEN_BASENAMES = new Set([
  'accidents.json',
  '.env',
  '.env.local',
  '.env.development',
  '.env.production'
])

export function resolveDatabasePath(candidate, fallbackPath) {
  return path.resolve(candidate || fallbackPath)
}

export function assertSafeDatabasePath(databasePath) {
  const resolved = path.resolve(databasePath)
  const base = path.basename(resolved).toLowerCase()
  if (FORBIDDEN_BASENAMES.has(base) || base.startsWith('.env')) {
    throw new Error(`拒绝将数据库路径指向受保护文件：${base}`)
  }
  const normalized = resolved.replaceAll('\\', '/').toLowerCase()
  if (normalized.includes('/public/data/') || normalized.endsWith('/workspace/accidents.json')) {
    throw new Error('拒绝将数据库路径指向事故快照或公开数据目录。')
  }
  if (existsSync(resolved) && statSync(resolved).isDirectory()) {
    throw new Error('数据库路径必须是文件，不能是目录。')
  }
  return resolved
}

export function sanitizeRecordId(value, { maxLength = 80 } = {}) {
  const id = String(value ?? '').trim()
  if (!id || id.length > maxLength) return null
  if (id.includes('..') || id.includes('/') || id.includes('\\')) return null
  if (!/^[A-Za-z0-9._:-]+$/.test(id)) return null
  return id
}
