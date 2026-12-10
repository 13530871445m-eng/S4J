import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { auditManifest, collectStaticClosure } from '../audit-workbench-build.mjs'

describe('workbench production build audit', () => {
  it('follows only static imports and allows heavy dynamic entries', () => {
    const manifest = {
      'index.html': { file: 'assets/index.js', isEntry: true, imports: ['_core.js'], dynamicImports: ['src/stores/visData.js'] },
      '_core.js': { file: 'assets/core.js', imports: [] },
      'src/stores/visData.js': { file: 'assets/visData.js', isDynamicEntry: true, imports: ['xlsx'] },
      xlsx: { file: 'assets/xlsx.js', imports: [] }
    }
    expect(collectStaticClosure(manifest, 'index.html')).toEqual(['index.html', '_core.js'])
    expect(auditManifest(manifest).violations).toEqual([])
  })

  it('rejects a forbidden module in the default static entry closure', () => {
    const manifest = {
      'index.html': { file: 'assets/index.js', isEntry: true, imports: ['src/stores/visData.js'] },
      'src/stores/visData.js': { file: 'assets/visData.js', imports: [] }
    }
    expect(auditManifest(manifest).violations[0]).toMatchObject({ token: 'visData' })
  })

  it('enables the manifest and exposes the audit as an npm script', () => {
    expect(readFileSync('vite.config.js', 'utf8')).toMatch(/manifest:\s*true/)
    expect(JSON.parse(readFileSync('package.json', 'utf8')).scripts['audit:workbench-build'])
      .toBe('node scripts/audit-workbench-build.mjs')
  })
})
