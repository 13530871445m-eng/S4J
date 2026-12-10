import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { auditManifest, collectStaticClosure } from './audit-workbench-build.mjs'

const projectRoot = path.resolve(fileURLToPath(new URL('../', import.meta.url)))

export function auditSpecialGasBuild() {
  const manifestPath = path.resolve(projectRoot, 'dist/.vite/manifest.json')
  if (!existsSync(manifestPath)) return { dynamicEntry: false, staticViolations: ['manifest-missing'], chunkBytes: null, manifestPath }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const staticAudit = auditManifest(manifest)
  const specialEntries = Object.entries(manifest).filter(([key, record]) => `${key} ${record.name || ''} ${record.file || ''}`.includes('SpecialGasWorkspace'))
  const dynamicEntry = specialEntries.some(([, record]) => record.isDynamicEntry)
  const staticClosure = collectStaticClosure(manifest)
  const staticViolations = [
    ...staticAudit.violations,
    ...staticClosure.filter((key) => /specialGas|SpecialGas|visData|element-plus|@arco/.test(key))
  ]
  const chunkBytes = specialEntries.map(([, record]) => record.file).filter(Boolean).map((file) => ({ file, bytes: statSync(path.resolve(projectRoot, 'dist', file)).size }))
  if (chunkBytes.some((item) => item.bytes > 250 * 1024)) staticViolations.push('special-gas-chunk-over-250kb')
  return { dynamicEntry, staticClosure, staticViolations, chunkBytes, manifestPath }
}

function run() { const result = auditSpecialGasBuild(); console.log(JSON.stringify({ ok: result.dynamicEntry && result.staticViolations.length === 0, ...result }, null, 2)); if (!result.dynamicEntry || result.staticViolations.length) process.exitCode = 1 }
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run()

