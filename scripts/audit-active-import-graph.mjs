import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const LOCAL_EXTENSIONS = ['.js', '.mjs', '.vue', '.json', '.css', '.sass', '.scss']

function isSupportedSource(filePath) {
  return ['.js', '.mjs', '.vue'].includes(path.extname(filePath).toLowerCase())
}

function resolveLocalImport(sourceFile, specifier, projectRoot) {
  let candidate
  if (specifier.startsWith('@/')) {
    candidate = path.join(projectRoot, 'src', specifier.slice(2))
  } else if (specifier.startsWith('@shared/')) {
    candidate = path.join(projectRoot, 'shared', specifier.slice('@shared/'.length))
  } else if (specifier.startsWith('.')) {
    candidate = path.resolve(path.dirname(sourceFile), specifier)
  } else {
    return null
  }

  if (existsSync(candidate)) return candidate
  for (const extension of LOCAL_EXTENSIONS) {
    if (existsSync(`${candidate}${extension}`)) return `${candidate}${extension}`
  }
  for (const extension of LOCAL_EXTENSIONS) {
    const indexFile = path.join(candidate, `index${extension}`)
    if (existsSync(indexFile)) return indexFile
  }
  return null
}

function readImportSpecifiers(source) {
  const specifiers = []
  const staticImport = /\bimport\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g
  const dynamicImport = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g
  for (const pattern of [staticImport, dynamicImport]) {
    let match
    while ((match = pattern.exec(source))) specifiers.push(match[1])
  }
  const dynamicImportCalls = [...source.matchAll(/\bimport\s*\(/g)]
  const literalDynamicImports = [...source.matchAll(/\bimport\s*\(\s*['"][^'"]+['"]\s*\)/g)]
  return {
    specifiers,
    hasDynamicImportViolation: dynamicImportCalls.length > literalDynamicImports.length
  }
}

export function auditActiveImports(entryPath, { projectRoot = path.resolve(path.dirname(entryPath), '../..') } = {}) {
  const entry = path.resolve(entryPath)
  const activeFiles = []
  const unresolvedLocalImports = []
  const queue = [entry]
  const visited = new Set()
  let dynamicImportViolations = 0

  while (queue.length) {
    const current = path.resolve(queue.shift())
    if (visited.has(current) || !existsSync(current)) continue
    visited.add(current)
    activeFiles.push(current)
    if (!isSupportedSource(current)) continue

    const source = readFileSync(current, 'utf8')
    const { specifiers, hasDynamicImportViolation } = readImportSpecifiers(source)
    if (hasDynamicImportViolation) dynamicImportViolations += 1
    for (const specifier of new Set(specifiers)) {
      const localFile = resolveLocalImport(current, specifier, projectRoot)
      if (localFile) queue.push(localFile)
      else if (specifier.startsWith('.') || specifier.startsWith('@/') || specifier.startsWith('@shared/')) {
        unresolvedLocalImports.push({ from: current, specifier })
      }
    }
  }

  return {
    entry,
    activeFiles,
    unresolvedLocalImports,
    dynamicImportViolations,
    ok: unresolvedLocalImports.length === 0 && dynamicImportViolations === 0
  }
}

function run() {
  const projectRoot = path.resolve(fileURLToPath(new URL('../', import.meta.url)))
  const entry = path.resolve(projectRoot, process.argv[2] || 'src/main.js')
  const result = auditActiveImports(entry, { projectRoot })
  const output = {
    ok: result.ok,
    entry: path.relative(projectRoot, result.entry).replaceAll('\\', '/'),
    activeFiles: result.activeFiles.map((file) => path.relative(projectRoot, file).replaceAll('\\', '/')),
    unresolvedLocalImports: result.unresolvedLocalImports.map((item) => ({
      from: path.relative(projectRoot, item.from).replaceAll('\\', '/'),
      specifier: item.specifier
    })),
    dynamicImportViolations: result.dynamicImportViolations,
    legacyCandidates: result.activeFiles
      .map((file) => path.relative(projectRoot, file).replaceAll('\\', '/'))
      .filter((file) => /(?:^|\/)(?:stores\/visData\.js|components\/(?:sidebar_tab|chart)\.vue)$/.test(file))
  }
  console.log(JSON.stringify(output, null, 2))
  if (!output.ok) process.exitCode = 1
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) run()

