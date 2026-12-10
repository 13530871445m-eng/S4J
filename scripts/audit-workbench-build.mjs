import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const FORBIDDEN_STATIC_TOKENS = Object.freeze([
  'MainPage',
  'visData',
  'xlsx',
  'GnnTrainingPanel',
  'vis-network'
])

function entryKey(manifest) {
  if (manifest['index.html']?.isEntry) return 'index.html'
  return Object.keys(manifest).find((key) => manifest[key]?.isEntry) || null
}

export function collectStaticClosure(manifest, startKey = entryKey(manifest)) {
  if (!startKey) return []
  const visited = new Set()
  const queue = [startKey]
  while (queue.length) {
    const key = queue.shift()
    if (!key || visited.has(key)) continue
    visited.add(key)
    for (const importedKey of manifest[key]?.imports || []) queue.push(importedKey)
  }
  return [...visited]
}

export function auditManifest(manifest) {
  const startKey = entryKey(manifest)
  const staticClosure = collectStaticClosure(manifest, startKey)
  const violations = []
  for (const key of staticClosure) {
    const record = manifest[key] || {}
    const description = `${key} ${record.name || ''} ${record.file || ''}`.toLowerCase()
    for (const token of FORBIDDEN_STATIC_TOKENS) {
      if (description.includes(token.toLowerCase())) violations.push({ token, module: key, file: record.file || null })
    }
  }
  return {
    entry: startKey,
    staticClosure,
    dynamicEntries: Object.entries(manifest)
      .filter(([, record]) => record?.isDynamicEntry)
      .map(([key, record]) => ({ module: key, file: record.file })),
    violations
  }
}

function run() {
  const projectRoot = path.resolve(fileURLToPath(new URL('../', import.meta.url)))
  const manifestPath = path.resolve(projectRoot, process.argv[2] || 'dist/.vite/manifest.json')
  let manifest
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch (cause) {
    console.error(JSON.stringify({ ok: false, manifestPath, error: cause?.message || String(cause) }, null, 2))
    process.exitCode = 1
    return
  }
  const result = auditManifest(manifest)
  const output = { ok: Boolean(result.entry) && result.violations.length === 0, manifestPath, ...result }
  console.log(JSON.stringify(output, null, 2))
  if (!output.ok) process.exitCode = 1
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) run()

export { FORBIDDEN_STATIC_TOKENS }
