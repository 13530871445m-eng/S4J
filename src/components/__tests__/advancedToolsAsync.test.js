import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('advanced tools async boundary', () => {
  it('loads heavyweight tools only through async component boundaries', () => {
    const source = readFileSync('src/components/workbench/AdvancedToolsWorkspace.vue', 'utf8')
    expect(source).toContain('defineAsyncComponent')
    for (const name of ['DataImportPanel.vue', 'AiSettingsPanel.vue', 'GnnTrainingPanel.vue', 'AlgorithmValidationPanel.vue']) {
      expect(source).toContain(`import('${name.startsWith('Data') ? './' : '@/components/'}${name}')`)
    }
    expect(source).not.toMatch(/^import .*?(visData|xlsx|GnnTrainingPanel|AiSettingsPanel)/m)
    expect(source).toContain("import('./AccidentCurationQueuePanel.vue')")
    expect(source).toContain("import('./GoldCaseReviewPanel.vue')")
    expect(source).toContain("import('./SourceBackedReviewPanel.vue')")
    expect(source).toContain("import('./RiskPointWorkbenchPanel.vue')")
    expect(source).toContain("title: '金标案例复核'")
    expect(source).toContain("title: '原文补档复核'")
    expect(source).toContain("title: 'GNN 管理'")
    expect(source).toContain("title: '风险点与 Bow-tie'")
  })

  it('keeps the default workbench page free of heavyweight tool imports', () => {
    const source = readFileSync('src/views/WorkbenchPage.vue', 'utf8')
    expect(source).not.toMatch(/from ['"].*(visData|xlsx|GnnTrainingPanel|AiSettingsPanel)/)
  })
})
