import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { auditSpecialGasBuild } from '../../scripts/audit-special-gas-build.mjs'

describe('special gas delivery boundary', () => {
  it('keeps the feature lazy, readable and honest', () => {
    const source = readFileSync(path.resolve('src/features/specialGas/pages/SpecialGasWorkspace.vue'), 'utf8')
    expect(source).toContain('研究级工程分析')
    expect(source).toContain('仿真')
    expect(source).not.toMatch(/比赛|竞赛|参赛|答辩|绝对准确|必然安全/)
    expect(source).not.toMatch(/visData|quasar|element-plus|@arco/)
  })

  it('reports the current build boundary without hiding oversized static entries', () => {
    const result = auditSpecialGasBuild()
    expect(result.dynamicEntry).toBe(true)
    expect(result.staticViolations).toEqual([])
  })
})

