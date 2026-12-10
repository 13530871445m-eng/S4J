import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const archiveDir = path.join(rootDir, 'archives', 'legacy-root-20260717')
const candidateDir = path.join(rootDir, 'tmp', 's4j-unified-candidate-20260717')
const sourceDirectories = ['src', 'server', 'shared', 'scripts', 'public', 'sources']
const dataFiles = [
  'server/workspace/accidents.json',
  'public/data/accidents.json',
  'server/data/reference_cases.json',
  'server/data/workbenchModels.json',
  'server/data/workbenchSources.json'
]

function posix(value) {
  return value.replaceAll('\\', '/')
}

function shouldSkip(relativePath) {
  const normalized = posix(relativePath)
  const segments = normalized.split('/').filter(Boolean)
  const basename = segments.at(-1) || ''
  if (segments.some((segment) => ['.git', '.superpowers', '__pycache__', 'python-cache', 'gnn-runs', 'tmp', 'release', 'node_modules', '.venv_runtime', '_runtime'].includes(segment))) return true
  if (/\.(?:sqlite|db)(?:[-.].*)?$/i.test(basename) || /\.(?:wal|shm|log)$/i.test(basename)) return true
  return false
}

function inventory(baseDir) {
  const files = []
  for (const directory of sourceDirectories) {
    const sourceDir = path.join(baseDir, directory)
    if (!existsSync(sourceDir)) continue
    const visit = (current, relativePath) => {
      if (shouldSkip(relativePath)) return
      const info = lstatSync(current)
      if (info.isSymbolicLink()) return
      if (info.isDirectory()) {
        for (const entry of readdirSync(current)) {
          visit(path.join(current, entry), `${relativePath}/${entry}`)
        }
        return
      }
      files.push({ path: posix(relativePath), size: info.size })
    }
    visit(sourceDir, directory)
  }
  return files.sort((a, b) => a.path.localeCompare(b.path))
}

function compareInventories(legacy, baseline, current) {
  const legacyMap = new Map(legacy.map((item) => [item.path, item.size]))
  const baselineMap = new Map(baseline.map((item) => [item.path, item.size]))
  const currentMap = new Map(current.map((item) => [item.path, item.size]))
  const allPaths = [...new Set([...legacyMap.keys(), ...baselineMap.keys(), ...currentMap.keys()])].sort()
  const result = { same: [], baselineOnly: [], currentOnly: [], changedFromLegacy: [], changedFromBaseline: [] }
  for (const filePath of allPaths) {
    const legacyHash = legacyMap.get(filePath)
    const baselineHash = baselineMap.get(filePath)
    const currentHash = currentMap.get(filePath)
    if (legacyHash === baselineHash && baselineHash === currentHash) result.same.push(filePath)
    if (!legacyHash && baselineHash) result.baselineOnly.push(filePath)
    if (!currentHash && legacyHash) result.currentOnly.push(filePath)
    if (legacyHash && baselineHash && legacyHash !== baselineHash) result.changedFromLegacy.push(filePath)
    if (baselineHash && currentHash && baselineHash !== currentHash) result.changedFromBaseline.push(filePath)
  }
  return result
}

function dataHashes(baseDir) {
  return dataFiles.map((relativePath) => {
    const filePath = path.join(baseDir, relativePath)
    if (!existsSync(filePath)) return { path: relativePath, status: 'missing' }
    const buffer = readFileSync(filePath)
    return { path: relativePath, status: 'present', size: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex') }
  })
}

const legacyInventory = inventory(archiveDir)
const baselineInventory = inventory(candidateDir)
const currentInventory = inventory(rootDir)
const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  version: '2.1.0',
  sourceOfTruth: 'tmp/s4j-unified-candidate-20260717',
  archivedLegacyRoot: 'archives/legacy-root-20260717',
  sourceInventory: {
    legacyFileCount: legacyInventory.length,
    baselineFileCount: baselineInventory.length,
    currentFileCount: currentInventory.length,
    legacy: legacyInventory,
    baseline: baselineInventory,
    current: currentInventory
  },
  comparison: compareInventories(legacyInventory, baselineInventory, currentInventory),
  dataHashes: {
    legacyArchive: dataHashes(archiveDir),
    refactorBaseline: dataHashes(candidateDir),
    unifiedRoot: dataHashes(rootDir)
  },
  rules: {
    oldRootOnlyModulesAreArchived: true,
    refactorBaselineWinsOnConflict: true,
    sqliteAndRuntimeCachesNotMerged: true,
    historicalSubmissionPackagesUntouched: true
  }
}

mkdirSync(archiveDir, { recursive: true })
const outputPath = path.join(archiveDir, 'merge-baseline.json')
writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
console.log(JSON.stringify({ outputPath: path.relative(rootDir, outputPath), legacyFileCount: legacyInventory.length, baselineFileCount: baselineInventory.length, currentFileCount: currentInventory.length, changedFromLegacy: report.comparison.changedFromLegacy.length }, null, 2))
