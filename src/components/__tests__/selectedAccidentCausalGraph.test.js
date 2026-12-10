import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

describe('SelectedAccidentCausalGraph', () => {
  it('uses a dynamic import, graph bounds and explicit network cleanup', () => {
    const componentPath = path.resolve(process.cwd(), 'src/components/SelectedAccidentCausalGraph.vue')
    expect(existsSync(componentPath)).toBe(true)
    if (!existsSync(componentPath)) return
    const source = readFileSync(componentPath, 'utf8')
    expect(source).toContain("import('vis-network/standalone')")
    expect(source).toContain('.slice(0, 25)')
    expect(source).toContain('.slice(0, 40)')
    expect(source).toContain('enabled: false')
    expect(source).toContain('hierarchical')
    expect(source).not.toContain("setOptions({ physics: true })")
    expect(source).toContain('network.destroy()')
  })
})
