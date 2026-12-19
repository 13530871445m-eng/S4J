// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import AccidentCurationQueuePanel from '../AccidentCurationQueuePanel.vue'

vi.mock('@/services/backendApi.js', () => ({
  fetchCurationQueue: vi.fn(async () => ({
    total: 1,
    items: [{ id: '28', accidentName: '反应釜爆炸事故', reasons: ['缺少间接原因'] }]
  }))
}))

describe('AccidentCurationQueuePanel', () => {
  it('lists incomplete archives and emits the selected accident id', async () => {
    const wrapper = mount(AccidentCurationQueuePanel, { props: { modelValue: true } })
    await flushPromises()
    expect(wrapper.text()).toContain('反应釜爆炸事故')
    expect(wrapper.text()).toContain('缺少间接原因')
    await wrapper.get('li button').trigger('click')
    expect(wrapper.emitted('open-accident').at(-1)).toEqual(['28'])
  })
})
