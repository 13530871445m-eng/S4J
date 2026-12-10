import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migratedFiles = [
  '../backendApi.js',
  '../workbenchApi.js',
  '../scenarioAnalysisApi.js',
  '../bayesian/pgmpyBridge.js',
  '../causal/scmCounterfactual.js',
  '../similarity/semanticBridge.js',
  '../trend/arimaBridge.js',
  '../../components/AlgorithmSwitchPanel.vue'
]

describe('authenticated API client migration', () => {
  it.each(migratedFiles)('%s has no direct fetch bypass', (relativePath) => {
    const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
    expect(source).not.toMatch(/\bfetch\s*\(/)
  })

  it('restores the server session before choosing login or workbench content', () => {
    const app = readFileSync(new URL('../../App.vue', import.meta.url), 'utf8')
    expect(app).toContain('account.bootstrap()')
    expect(app).toContain('account.bootstrapped')
    expect(app).toContain('正在恢复本机会话')
  })
})
