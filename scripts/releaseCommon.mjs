import { createHash } from 'node:crypto'
import { listHeuristicBackfillRecords } from '../shared/services/heuristicBackfill.js'
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const RELEASE_VERSION = '2.1.0'
export const RELEASE_RUNTIME_SEGMENTS = ['node_modules', '.venv_runtime', '_runtime']
export const RELEASE_SIZE_LIMIT_BYTES = 800000000
export const ACCIDENT_DATA_FILES = [
  'server/workspace/accidents.json',
  'public/data/accidents.json',
  'server/data/reference_cases.json',
  'server/data/workbenchModels.json',
  'server/data/workbenchSources.json'
]

const TEXT_EXTENSIONS = new Set([
  '.bat', '.cjs', '.css', '.env', '.html', '.js', '.json', '.md', '.mjs',
  '.py', '.ps1', '.pth', '.cfg', '.sass', '.scss', '.txt', '.vue', '.yaml', '.yml'
])

function toPosix(value) {
  return value.replaceAll('\\', '/')
}

export function formatReleaseDate(date = new Date()) {
  return date.toISOString().slice(0, 10).replaceAll('-', '')
}

export function readJsonUtf8(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'))
}

export function extractAccidentItems(payload) {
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

export function hashAccidentPayloads(items = []) {
  const canonical = [...items]
    .sort((left, right) => String(left?.id ?? '').localeCompare(String(right?.id ?? ''), 'zh-CN', { numeric: true }))
    .map((item) => stableStringify(item))
    .join('\n')
  return createHash('sha256').update(canonical).digest('hex')
}

export function compareAccidentSnapshotPayloads(workspaceItems, publicItems) {
  const workspaceBackfill = listHeuristicBackfillRecords(workspaceItems)
  if (workspaceBackfill.length > 0) {
    throw new Error(`Official workspace snapshot contains ${workspaceBackfill.length} heuristic backfill records`)
  }

  const publicBackfill = listHeuristicBackfillRecords(publicItems)
  const workspaceHash = hashAccidentPayloads(workspaceItems)
  const publicHash = hashAccidentPayloads(publicItems)
  if (workspaceHash !== publicHash) {
    const backfillNote = publicBackfill.length > 0
      ? `; public/data contains ${publicBackfill.length} non-authoritative heuristic backfill records`
      : ''
    throw new Error(`Accident payloads differ between workspace and public snapshots${backfillNote}`)
  }
  return { payloadHash: workspaceHash, publicHeuristicBackfillCount: publicBackfill.length }
}

function normalizeIdSet(items, sourceName) {
  const ids = items.map((item) => String(item?.id ?? '').trim())
  const invalid = ids.filter((id) => !id || !/^\d+$/.test(id))
  if (invalid.length > 0) {
    throw new Error(`${sourceName} contains ${invalid.length} invalid accident IDs`)
  }
  const unique = new Set(ids)
  if (unique.size !== ids.length) {
    throw new Error(`${sourceName} contains duplicate accident IDs`)
  }
  return [...unique].sort((a, b) => Number(a) - Number(b))
}

export function validateAccidentData(rootDir = projectRoot) {
  const workspacePath = path.join(rootDir, ACCIDENT_DATA_FILES[0])
  const publicPath = path.join(rootDir, ACCIDENT_DATA_FILES[1])
  const workspacePayload = readJsonUtf8(workspacePath)
  const publicPayload = readJsonUtf8(publicPath)
  const workspaceItems = extractAccidentItems(workspacePayload)
  const publicItems = extractAccidentItems(publicPayload)
  const expectedCount = Number(workspacePayload?.count || workspaceItems.length)

  if (workspaceItems.length !== expectedCount) {
    throw new Error(`Workspace accident count mismatch: declared ${expectedCount}, actual ${workspaceItems.length}`)
  }
  if (workspaceItems.length !== publicItems.length) {
    throw new Error(`Accident count mismatch: workspace ${workspaceItems.length}, public ${publicItems.length}`)
  }

  const workspaceIds = normalizeIdSet(workspaceItems, 'server/workspace/accidents.json')
  const publicIds = normalizeIdSet(publicItems, 'public/data/accidents.json')
  if (workspaceIds.join(',') !== publicIds.join(',')) {
    throw new Error('Accident ID sets differ between workspace and public snapshots')
  }

  const payload = compareAccidentSnapshotPayloads(workspaceItems, publicItems)

  const requiredFields = ['id', '事故名称', '事故类型', '事故等级', 'accimapCauses']
  const incomplete = []
  for (const [index, item] of workspaceItems.entries()) {
    for (const field of requiredFields) {
      const value = item?.[field]
      const valid = field === 'accimapCauses'
        ? Array.isArray(value)
        : value !== undefined && value !== null && String(value).trim() !== ''
      if (!valid) incomplete.push({ index, id: item?.id ?? null, field })
    }
  }
  if (incomplete.length > 0) {
    throw new Error(`Accident critical fields incomplete: ${JSON.stringify(incomplete.slice(0, 5))}`)
  }

  return {
    count: workspaceItems.length,
    ids: workspaceIds,
    idHash: createHash('sha256').update(workspaceIds.join('\n')).digest('hex'),
    payloadHash: payload.payloadHash,
    files: ACCIDENT_DATA_FILES.map((relativePath) => {
      const filePath = path.join(rootDir, relativePath)
      const buffer = readFileSync(filePath)
      return {
        path: relativePath,
        size: buffer.length,
        sha256: createHash('sha256').update(buffer).digest('hex')
      }
    })
  }
}

export function shouldExcludeReleasePath(relativePath) {
  const normalized = toPosix(relativePath).replace(/^\.\//, '')
  const segments = normalized.split('/').filter(Boolean)
  const basename = segments.at(-1) || ''
  const forbiddenSegments = new Set([
    '.git', '.superpowers', 'archives', 'tmp', 'release',
    '__pycache__', '.cache', 'python-cache', 'gnn-runs',
    'gold-case-review', 'source-backed-review', 'agent-artifacts', '__tests__'
  ])
  if (segments.some((segment) => forbiddenSegments.has(segment))) return true
  if (normalized.includes('telemetry/adapters')) return true
  if (/\.(?:sqlite|db)(?:[-.].*)?$/i.test(basename)) return true
  if (/(?:\.sqlite-(?:wal|shm)|\.(?:wal|shm))$/i.test(basename)) return true
  if (/\.(?:log|tmp)$/i.test(basename)) return true
  if (/\.(?:key|dpapi)$/i.test(basename) || /\.key\./i.test(basename)) return true
  if (/\.bak-/i.test(basename)) return true
  if (basename === 'model_int8.onnx') return true
  return false
}

export function copyTree(sourceDir, targetDir, relativeRoot = '') {
  if (!existsSync(sourceDir)) throw new Error(`Missing source directory: ${sourceDir}`)
  const sourceRoot = path.resolve(sourceDir)
  cpSync(sourceRoot, targetDir, {
    recursive: true,
    force: true,
    errorOnExist: false,
    dereference: false,
    filter(sourcePath) {
      const info = lstatSync(sourcePath)
      if (info.isSymbolicLink()) return false
      const relative = path.relative(sourceRoot, sourcePath)
      const releasePath = relative
        ? `${relativeRoot}/${toPosix(relative)}`
        : relativeRoot
      return !shouldExcludeReleasePath(releasePath)
    }
  })
}

export function copyPath(sourcePath, targetPath, relativePath = path.basename(sourcePath)) {
  if (!existsSync(sourcePath)) throw new Error(`Missing source path: ${sourcePath}`)
  if (statSync(sourcePath).isDirectory()) {
    copyTree(sourcePath, targetPath, relativePath)
    return
  }
  if (shouldExcludeReleasePath(relativePath)) return
  mkdirSync(path.dirname(targetPath), { recursive: true })
  copyFileSync(sourcePath, targetPath)
}

export function listFiles(rootDir, { skipSegments = [] } = {}) {
  const files = []
  const visit = (current, relativeRoot) => {
    if (shouldExcludeReleasePath(relativeRoot)) return
    const segments = toPosix(relativeRoot).split('/').filter(Boolean)
    if (segments.some((segment) => skipSegments.includes(segment))) return
    const info = lstatSync(current)
    if (info.isSymbolicLink()) return
    if (info.isDirectory()) {
      for (const entry of readdirSync(current)) {
        const childRelative = relativeRoot ? `${relativeRoot}/${entry}` : entry
        visit(path.join(current, entry), childRelative)
      }
      return
    }
    files.push({ relativePath: toPosix(relativeRoot), absolutePath: current, size: info.size })
  }
  if (existsSync(rootDir)) visit(rootDir, '')
  return files.sort((a, b) => a.relativePath.localeCompare(b.relativePath))
}

export function hashFile(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

export function releaseFileEntries(rootDir, {
  includeGeneratedFiles = false,
  skipSegments = RELEASE_RUNTIME_SEGMENTS
} = {}) {
  return listFiles(rootDir, { skipSegments })
    .filter(({ relativePath }) => includeGeneratedFiles || !['release-manifest.json', 'checksums.sha256'].includes(relativePath))
    .map(({ relativePath, absolutePath, size }) => ({
      path: relativePath,
      size,
      sha256: hashFile(absolutePath)
    }))
}

export function writeChecksums(rootDir, baseEntries = null) {
  const entries = baseEntries
    ? [
      ...baseEntries,
      {
        path: 'release-manifest.json',
        size: statSync(path.join(rootDir, 'release-manifest.json')).size,
        sha256: hashFile(path.join(rootDir, 'release-manifest.json'))
      }
    ]
    : releaseFileEntries(rootDir, { includeGeneratedFiles: true })
      .filter((entry) => entry.path !== 'checksums.sha256')
  const content = `${entries.map((entry) => `${entry.sha256}  ${entry.path}`).join('\n')}\n`
  writeFileSync(path.join(rootDir, 'checksums.sha256'), content, 'utf8')
  return entries
}

function isTextFile(relativePath) {
  const basename = path.basename(relativePath)
  return TEXT_EXTENSIONS.has(path.extname(basename).toLowerCase()) || basename.startsWith('.env')
}

const DEVELOPER_ABSOLUTE_PATHS = [
  /[A-Za-z]:\\Users\\/,
  /[A-Za-z]:\/Users\//,
  /[A-Za-z]:\\Code\\/,
  /[A-Za-z]:\/Code\//,
  /file:\/\/\/+[A-Za-z]:\/Users\//,
  /file:\/\/\/+[A-Za-z]:\/Code\//
]

export function sanitizeRuntimeHostPaths(runtimeDir) {
  if (!existsSync(runtimeDir)) return 0
  let rewritten = 0
  for (const file of listFiles(runtimeDir)) {
    const normalized = toPosix(file.relativePath)
    if (!isTextFile(normalized) || file.size >= 2 * 1024 * 1024) continue
    const source = readFileSync(file.absolutePath, 'utf8')
    const next = source
      .replace(/([A-Za-z]:[\\/])Users([\\/])/g, '$1portable-user$2')
      .replace(/([A-Za-z]:[\\/])Code([\\/])/g, '$1portable-code$2')
    if (next !== source) {
      writeFileSync(file.absolutePath, next, 'utf8')
      rewritten += 1
    }
  }
  return rewritten
}

export function findDeveloperAbsolutePaths(rootDir) {
  const matches = []
  for (const file of listFiles(rootDir, {
    skipSegments: ['node_modules', '.venv_runtime', 'dist']
  })) {
    const normalized = toPosix(file.relativePath)
    if (!isTextFile(normalized) || /^(?:node_modules|\.venv_runtime|dist)\//.test(normalized)) continue
    const source = readFileSync(file.absolutePath, 'utf8')
    for (const pattern of DEVELOPER_ABSOLUTE_PATHS) {
      if (pattern.test(source)) matches.push({ path: normalized, needle: pattern.source })
    }
  }
  return matches
}
