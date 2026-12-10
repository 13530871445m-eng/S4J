import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { auditActiveImports } from '../../../scripts/audit-active-import-graph.mjs'

describe('legacy UI reachability', () => {
  it('keeps the production import graph free of legacy workspace roots', () => {
    const result = auditActiveImports(path.resolve('src/main.js'))
    for (const forbidden of ['stores/visData.js', 'components/sidebar_tab.vue', 'components/chart.vue']) {
      expect(result.activeFiles.some((file) => file.replaceAll('\\', '/').endsWith(forbidden))).toBe(false)
    }
  })
})
