// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import WorkbenchNavigation from '../workbench/WorkbenchNavigation.vue'
import { useAccount } from '@/stores/account'

function mountWithPermissions(permissions = [], options = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const account = useAccount()
  account.permissions = permissions
  return mount(WorkbenchNavigation, {
    props: { activeView: 'overview', collapsed: false },
    global: { plugins: [pinia] },
    ...options
  })
}

describe('unified workbench navigation', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('uses complete human-readable navigation labels', () => {
    const wrapper = mountWithPermissions(['agent.use', 'monitor.read'])
    for (const label of ['工作台总览', '事故检索', '特气安全', '安全场景', '监测预警', '高级工具', '退出登录']) {
      expect(wrapper.text()).toContain(label)
    }
  })

  it('shows Agent 副驾 entry when user has agent.use permission', () => {
    const wrapper = mountWithPermissions(['agent.use'])
    expect(wrapper.text()).toContain('Agent 副驾')
  })

  it('hides Agent 副驾 entry when user lacks agent.use permission', () => {
    const wrapper = mountWithPermissions([])
    expect(wrapper.text()).not.toContain('Agent 副驾')
  })

  it('hides 监测预警 entry when user lacks monitor.read permission', () => {
    const wrapper = mountWithPermissions(['agent.use'])
    expect(wrapper.text()).not.toContain('监测预警')
  })

  it('has no legacy shell import or single-character navigation', () => {
    const source = readFileSync('src/views/WorkbenchPage.vue', 'utf8')
    expect(source).not.toMatch(/MainPage\.vue|LegacyMainPage|mode === 'legacy'/)
    expect(source).not.toMatch(/>析<|>旧<|>景<|>退</)
    expect(source).not.toContain('进入兼容工作台')
  })

  it('adds a lazy special-gas workspace without touching legacy routes', () => {
    const navigation = readFileSync('src/components/workbench/WorkbenchNavigation.vue', 'utf8')
    const page = readFileSync('src/views/WorkbenchPage.vue', 'utf8')
    expect(navigation).toContain("{ key: 'special-gas', label: '特气安全'")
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
