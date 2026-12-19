// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { notifyError, notifySuccess, notifyWarning, resetNotifyDedupe } from '../notify.js'
import { resetToastStore, toastStore, TOAST_LIMIT } from '../toastStore.js'
import S4jToastHost from '@/components/ui/S4jToastHost.vue'

describe('S4j toast', () => {
  beforeEach(() => {
    resetToastStore()
    resetNotifyDedupe()
    vi.useFakeTimers()
  })

  afterEach(() => {
    resetToastStore()
    resetNotifyDedupe()
    vi.useRealTimers()
  })

  it('keeps the public notify signatures and maps them onto the toast queue', () => {
    notifySuccess('报告已开始下载')
    notifyWarning('当前角色无权限')
    notifyError('导出失败')
    expect(toastStore.state.items.map((item) => [item.level, item.role, item.message])).toEqual([
      ['success', 'status', '报告已开始下载'],
      ['warning', 'alert', '当前角色无权限'],
      ['error', 'alert', '导出失败']
    ])
  })

  it('caps the visible queue at four toasts and dismisses manually', () => {
    for (let index = 1; index <= TOAST_LIMIT + 2; index += 1) notifySuccess(`提示 ${index}`)
    expect(toastStore.state.items).toHaveLength(TOAST_LIMIT)
    expect(toastStore.state.items[0].message).toBe('提示 3')
    const closing = toastStore.state.items[0].id
    toastStore.dismiss(closing)
    expect(toastStore.state.items.some((item) => item.id === closing)).toBe(false)
  })

  it('renders status and alert roles and removes a toast from the host', async () => {
    notifyError('目录加载失败')
    const wrapper = mount(S4jToastHost)
    const toast = wrapper.get('[role="alert"]')
    expect(toast.text()).toContain('目录加载失败')
    await toast.get('button').trigger('click')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    wrapper.unmount()
  })
})
