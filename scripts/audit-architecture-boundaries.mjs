import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { auditActiveImports } from './audit-active-import-graph.mjs'
import { auditManifest } from './audit-workbench-build.mjs'

const projectRoot = path.resolve(fileURLToPath(new URL('../', import.meta.url)))

function readManifest() {
  const manifestPath = path.resolve(projectRoot, 'dist/.vite/manifest.json')
  if (!existsSync(manifestPath)) return { manifestPath, manifest: null }
  return { manifestPath, manifest: JSON.parse(readFileSync(manifestPath, 'utf8')) }
}

function collectIndexImportBreaks(indexPath, indexSource) {
  const breaks = []
  const importPattern = /from\s+['"](\.[^'"]+)['"]/g
  let match
  while ((match = importPattern.exec(indexSource))) {
    const resolved = path.resolve(path.dirname(indexPath), match[1])
    if (!existsSync(resolved)) breaks.push({ specifier: match[1], resolved })
  }
  return breaks
}

export function auditArchitecture() {
  const indexPath = path.resolve(projectRoot, 'server/index.js')
  const indexSource = readFileSync(indexPath, 'utf8')
  const indexImportBreaks = collectIndexImportBreaks(indexPath, indexSource)
  const packageJson = JSON.parse(readFileSync(path.resolve(projectRoot, 'package.json'), 'utf8'))
  const dependencies = { ...packageJson.dependencies, ...packageJson.devDependencies }
  const activeImports = auditActiveImports(path.resolve(projectRoot, 'src/main.js'), { projectRoot })
  const { manifestPath, manifest } = readManifest()
  const manifestAudit = manifest ? auditManifest(manifest) : { violations: [{ token: 'manifest-missing', module: null, file: null }] }
  const forbiddenDependencies = Object.keys(dependencies)
    .filter((name) => ['@arco-design/web-vue', 'element-plus'].includes(name))

  return {
    ok: indexSource.split(/\r?\n/).length <= 200
      && !/pathname ===|pathname\.startsWith/.test(indexSource)
      && forbiddenDependencies.length === 0
      && activeImports.ok
      && manifestAudit.violations.length === 0
      && indexImportBreaks.length === 0,
    serverIndexLines: indexSource.split(/\r?\n/).length,
    directRouteBranches: (indexSource.match(/pathname ===|pathname\.startsWith/g) || []).length,
    forbiddenDependencies,
    activeLegacyFiles: activeImports.activeFiles
      .filter((file) => /(?:stores[\\/]visData\.js|components[\\/](?:sidebar_tab|chart)\.vue)$/.test(file))
      .map((file) => path.relative(projectRoot, file).replaceAll('\\', '/')),
    unresolvedLocalImports: activeImports.unresolvedLocalImports,
    indexImportBreaks,
    dynamicImportViolations: activeImports.dynamicImportViolations,
    entryViolations: manifestAudit.violations,
    manifestPath
  }
}

function run() {
  const result = auditArchitecture()
  console.log(JSON.stringify(result, null, 2))
  if (!result.ok) process.exitCode = 1
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) run()

