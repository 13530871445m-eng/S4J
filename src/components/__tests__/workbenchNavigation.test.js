// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import WorkbenchNavigation from '../workbench/WorkbenchNavigation.vue'
import WorkbenchHeader from '../workbench/WorkbenchHeader.vue'

function mountNavigation(props = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  return mount(WorkbenchNavigation, {
    props: { activeView: 'special-gas', collapsed: false, ...props },
    global: { plugins: [pinia] }
  })
}

describe('unified workbench navigation (1.B + 3.A)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('converges primary navigation to exactly 5 task-oriented entries', () => {
    const wrapper = mountNavigation()
    const navButtons = wrapper.findAll('.navigation-items button')
    expect(navButtons).toHaveLength(5)
    expect(navButtons.map((btn) => btn.text())).toEqual([
      '特气诊断',
      '风险台账与整改',
      '历史事故证据库',
      '专家复核与验证',
      '系统与数据管理'
    ])
    expect(wrapper.text()).toContain('退出登录')
  })

  it('excludes real-time monitoring and GNN from primary navigation by default', () => {
    const wrapper = mountNavigation()
    expect(wrapper.text()).not.toContain('监测预警')
    expect(wrapper.text()).not.toContain('GNN')
    expect(wrapper.text()).not.toContain('Agent 副驾')
  })

  it('exposes AI 副驾 quick trigger in WorkbenchHeader when permitted', async () => {
    const allowed = mount(WorkbenchHeader, {
      props: { title: '特气诊断', filterable: false, showCopilot: true, copilotActive: false }
    })
    const button = allowed.find('[data-action="toggle-copilot"]')
    expect(button.exists()).toBe(true)
    expect(button.text()).toContain('AI 副驾')
    await button.trigger('click')
    expect(allowed.emitted('open-copilot')).toHaveLength(1)

    const denied = mount(WorkbenchHeader, {
      props: { title: '特气诊断', filterable: false, showCopilot: false }
    })
    expect(denied.find('[data-action="toggle-copilot"]').exists()).toBe(false)
  })

  it('has no legacy shell import or single-character navigation', () => {
    const source = readFileSync('src/views/WorkbenchPage.vue', 'utf8')
    expect(source).not.toMatch(/MainPage\.vue|LegacyMainPage|mode === 'legacy'/)
    expect(source).not.toMatch(/>析<|>旧<|>景<|>退</)
    expect(source).not.toContain('进入兼容工作台')
  })

  it('defaults WorkbenchPage to lazy special-gas workspace without static specialGas imports', () => {
    const navigation = readFileSync('src/components/workbench/WorkbenchNavigation.vue', 'utf8')
    const page = readFileSync('src/views/WorkbenchPage.vue', 'utf8')
    expect(navigation).toContain("{ key: 'special-gas', label: '特气诊断'")
    expect(page).toContain("const activeView = ref('special-gas')")
    expect(page).toContain("defineAsyncComponent(() => import('@/features/specialGas/pages/SpecialGasWorkspace.vue'))")
    expect(page).toContain("activeView === 'special-gas'")
    expect(page).not.toMatch(/specialGas.*from\s+['"]/)
  })

  it('lazy-loads AgentWorkspace in WorkbenchPage', () => {
    const page = readFileSync('src/views/WorkbenchPage.vue', 'utf8')
    expect(page).toContain("defineAsyncComponent(() => import('@/components/agent/AgentWorkspace.vue'))")
    expect(page).toContain("activeView === 'agent'")
  })
})
