// @vitest-environment happy-dom
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import S4jConfirmDialog from '../S4jConfirmDialog.vue'

describe('S4jConfirmDialog', () => {
  it('focuses cancel by default and emits confirm or cancel', async () => {
    const wrapper = mount(S4jConfirmDialog, {
      props: {
        open: true,
        title: '删除配置',
        message: '将删除 AI 配置「主接口」。',
        confirmText: '删除',
        cancelText: '取消',
        danger: true
      }
    })
    await nextTick()
    const cancel = document.body.querySelector('[data-testid="s4j-confirm-cancel"]')
    const accept = document.body.querySelector('[data-testid="s4j-confirm-accept"]')
    expect(document.activeElement).toBe(cancel)
    expect(document.body.textContent).toContain('将删除 AI 配置「主接口」。')
    accept.click()
    expect(wrapper.emitted('confirm')).toHaveLength(1)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(wrapper.emitted('cancel')).toHaveLength(1)
    wrapper.unmount()
  })

  it('gives each open dialog its own labelledby id', async () => {
    const first = mount(S4jConfirmDialog, { props: { open: true, title: '第一项确认', message: '说明甲' } })
    const second = mount(S4jConfirmDialog, { props: { open: true, title: '第二项确认', message: '说明乙' } })
    await nextTick()
    const dialogs = [...document.body.querySelectorAll('[role="alertdialog"]')]
    const labelledBy = dialogs.map((node) => node.getAttribute('aria-labelledby'))
    const describedBy = dialogs.map((node) => node.getAttribute('aria-describedby'))
    expect(labelledBy).toHaveLength(2)
    expect(new Set(labelledBy).size).toBe(2)
    expect(new Set(describedBy).size).toBe(2)
    labelledBy.forEach((id) => expect(document.getElementById(id)?.textContent).toMatch(/确认/))
    first.unmount()
    second.unmount()
  })

  it('does not confirm while loading', async () => {
    const wrapper = mount(S4jConfirmDialog, {
      props: { open: true, loading: true, title: '正在处理' }
    })
    await nextTick()
    document.body.querySelector('[data-testid="s4j-confirm-accept"]').click()
    expect(wrapper.emitted('confirm')).toBeFalsy()
    wrapper.unmount()
  })
})
