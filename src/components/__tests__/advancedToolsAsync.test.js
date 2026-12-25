// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AdvancedToolsWorkspace from '../workbench/AdvancedToolsWorkspace.vue'
import DataImportPanel from '../workbench/DataImportPanel.vue'
import AlgorithmValidationPanel from '../AlgorithmValidationPanel.vue'
import { useAccount } from '@/stores/account'

vi.mock('@/services/workbenchApi.js', () => ({
  fetchWorkbenchTrust: vi.fn(async () => ({ sources: [], models: [] }))
}))

function mountTools(props = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const account = useAccount()
  account.permissions = [
    'data.import',
    'workbench.read',
    'validation.annotate',
    'validation.read',
    'model.manage',
    'users.manage',
    'system.manage'
  ]
  return mount(AdvancedToolsWorkspace, {
    props,
    global: { plugins: [pinia] }
  })
}

describe('advanced tools async boundary, inline mode, and 3.A research gating', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.localStorage.removeItem('s4j.workbench.researchMode')
    window.history.replaceState({}, '', '/')
  })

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
    expect(source).toContain('inline')
  })

  it('keeps the default workbench page free of heavyweight tool imports', () => {
    const source = readFileSync('src/views/WorkbenchPage.vue', 'utf8')
    expect(source).not.toMatch(/from ['"].*(visData|xlsx|GnnTrainingPanel|AiSettingsPanel)/)
  })

  it('hides GNN management by default and reveals it only in research mode or ?experimental=1', async () => {
    const wrapper = mountTools({ section: 'system' })
    expect(wrapper.find('[data-tool-key="gnn"]').exists()).toBe(false)

    await wrapper.get('[data-tool-key="system"]').trigger('click')
    await wrapper.get('[data-action="toggle-research-mode"]').setValue(true)
    await wrapper.get('[data-action="close-tool"]').trigger('click')
    expect(wrapper.find('[data-tool-key="gnn"]').exists()).toBe(true)

    window.localStorage.removeItem('s4j.workbench.researchMode')
    window.history.replaceState({}, '', '/?experimental=1')
    const urlWrapper = mountTools({ section: 'system' })
    expect(urlWrapper.find('[data-tool-key="gnn"]').exists()).toBe(true)
  })

  it('renders embedded subpanels inline without fixed overlay while preserving standalone modal mode', () => {
    const inlineImport = mount(DataImportPanel, { props: { modelValue: true, inline: true }, global: { plugins: [createPinia()] } })
    expect(inlineImport.find('.tool-inline').exists()).toBe(true)
    expect(inlineImport.find('.tool-overlay').exists()).toBe(false)

    const modalImport = mount(DataImportPanel, { props: { modelValue: true, inline: false }, global: { plugins: [createPinia()] } })
    expect(modalImport.find('.tool-overlay').exists()).toBe(true)

    const inlineValidation = mount(AlgorithmValidationPanel, { props: { modelValue: true, inline: true } })
    expect(inlineValidation.find('.panel-inline').exists()).toBe(true)
    expect(inlineValidation.find('.panel-overlay').exists()).toBe(false)
  })

  it('ensures all 8 embedded tool subpanels support non-blocking inline mode', () => {
    const panels = [
      'src/components/workbench/DataImportPanel.vue',
      'src/components/workbench/AccidentCurationQueuePanel.vue',
      'src/components/workbench/GoldCaseReviewPanel.vue',
      'src/components/workbench/SourceBackedReviewPanel.vue',
      'src/components/workbench/RiskPointWorkbenchPanel.vue',
      'src/components/AlgorithmValidationPanel.vue',
      'src/components/AiSettingsPanel.vue',
      'src/components/GnnTrainingPanel.vue'
    ]
    for (const file of panels) {
      const source = readFileSync(file, 'utf8')
      expect(source).toContain('inline: {')
      expect(source).toMatch(/tool-inline|panel-inline/)
    }
  })
})
