import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  findDeveloperAbsolutePaths,
  hashFile,
  listFiles,
  projectRoot,
  releaseFileEntries,
  RELEASE_VERSION,
  validateAccidentData
} from './releaseCommon.mjs'

function parseArgs(argv) {
  const index = argv.indexOf('--dir')
  return index >= 0 && argv[index + 1] ? path.resolve(argv[index + 1]) : null
}

export function findLatestRelease(rootDir = projectRoot) {
  const releaseRoot = path.join(rootDir, 'release')
  if (!existsSync(releaseRoot)) return null
  const names = readdirSync(releaseRoot)
    .filter((name) => /^提交包_统一版_\d{8}$/.test(name))
  const unique = [...new Set(names)].sort().reverse()
  return unique[0] ? path.join(releaseRoot, unique[0]) : null
}

function assertRequiredLayout(releaseDir) {
  const projectDir = path.join(releaseDir, '01程序', '项目文件')
  const required = [
    'src/App.vue',
    'src/views/WorkbenchPage.vue',
    'src/features/specialGas',
    'server/index.js',
    'server/app/lifecycle.js',
    'server/routes/router.js',
    'server/domains/specialGas',
    'server/workspace/accidents.json',
    'public/data/accidents.json',
    'dist/.vite/manifest.json',
    'node_modules',
    '.venv_runtime/Scripts/python.exe',
    '.venv_runtime/pyvenv.cfg',
    '_runtime/node/node.exe',
    'Start-S4J-Workspace.bat',
    'Stop-S4J-Workspace.bat'
  ]
  const missing = required.filter((relativePath) => !existsSync(path.join(projectDir, relativePath)))
  if (missing.length > 0) throw new Error(`Release layout incomplete: ${missing.join(', ')}`)
  return projectDir
}

function assertForbiddenFiles(releaseDir) {
  const forbidden = []
  for (const file of listFiles(releaseDir)) {
    const relative = file.relativePath
    const segments = relative.split('/')
    const basename = segments.at(-1) || ''
    if (segments.includes('.git') || segments.includes('.superpowers') || segments.includes('archives')) forbidden.push(relative)
    if (segments.includes('python-cache') || segments.includes('gnn-runs')) forbidden.push(relative)
    if (/\.(?:sqlite|db)(?:[-.].*)?$/i.test(basename) || /\.(?:wal|shm|log)$/i.test(basename)) forbidden.push(relative)
  }
  if (forbidden.length > 0) throw new Error(`Forbidden runtime files in release: ${forbidden.slice(0, 10).join(', ')}`)
}

function verifyChecksums(releaseDir, actualEntries) {
  const checksumPath = path.join(releaseDir, 'checksums.sha256')
  const lines = readFileSync(checksumPath, 'utf8').split(/\r?\n/).filter(Boolean)
  const expected = new Map()
  for (const line of lines) {
    const match = line.match(/^([a-f0-9]{64})\s+(.+)$/i)
    if (!match) throw new Error(`Invalid checksum line: ${line}`)
    expected.set(match[2].replaceAll('\\', '/'), match[1].toLowerCase())
  }
  const actualIndex = new Map(actualEntries.map((entry) => [entry.path, entry.sha256]))
  actualIndex.set('release-manifest.json', hashFile(path.join(releaseDir, 'release-manifest.json')))
  for (const [relativePath, digest] of expected) {
    if (relativePath === 'checksums.sha256') continue
    const absolutePath = path.join(releaseDir, relativePath)
    if (!existsSync(absolutePath)) throw new Error(`Checksum file missing from release: ${relativePath}`)
    if (actualIndex.get(relativePath) !== digest) throw new Error(`Checksum mismatch: ${relativePath}`)
  }
  return expected.size
}

export function verifyRelease(releaseDir) {
  if (!releaseDir || !existsSync(releaseDir)) throw new Error('Release directory not found')
  const projectDir = assertRequiredLayout(releaseDir)
  assertForbiddenFiles(releaseDir)
  const packageJson = JSON.parse(readFileSync(path.join(projectDir, 'package.json'), 'utf8'))
  if (packageJson.version !== RELEASE_VERSION) throw new Error(`Release version must be ${RELEASE_VERSION}`)

  const data = validateAccidentData(projectDir)
  const manifest = JSON.parse(readFileSync(path.join(releaseDir, 'release-manifest.json'), 'utf8'))
  if (manifest.version !== RELEASE_VERSION) throw new Error('Release manifest version mismatch')
  if (manifest.data.accidentCount !== data.count || manifest.data.accidentIdHash !== data.idHash) {
    throw new Error('Release manifest accident data mismatch')
  }
  const pathMatches = findDeveloperAbsolutePaths(projectDir)
  if (pathMatches.length > 0) throw new Error(`Developer absolute paths found in release: ${JSON.stringify(pathMatches.slice(0, 5))}`)

  const actualEntries = releaseFileEntries(releaseDir)
  const manifestEntries = Array.isArray(manifest.files) ? manifest.files : []
  const actualIndex = new Map(actualEntries.map((entry) => [entry.path, `${entry.size}:${entry.sha256}`]))
  const manifestIndex = new Map(manifestEntries.map((entry) => [entry.path, `${entry.size}:${entry.sha256}`]))
  if (actualIndex.size !== manifestIndex.size || [...actualIndex].some(([key, value]) => manifestIndex.get(key) !== value)) {
    throw new Error('Release manifest file list or hash is stale')
  }
  const checksumCount = verifyChecksums(releaseDir, actualEntries)
  return { releaseDir, version: packageJson.version, accidentCount: data.count, fileCount: actualEntries.length, checksumCount }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const releaseDir = parseArgs(process.argv.slice(2)) || findLatestRelease()
  const result = verifyRelease(releaseDir)
  console.log(JSON.stringify({ ...result, releaseDir: path.relative(projectRoot, result.releaseDir) }, null, 2))
}
