// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import S4jFormField from '../S4jFormField.vue'

describe('S4jFormField', () => {
  it('associates the label and error text with the slotted control', async () => {
    const wrapper = mount(S4jFormField, {
      props: { label: '事故名称', error: '不能为空' },
      slots: { default: '<input />' }
    })
    await flushPromises()
    const input = wrapper.get('input')
    const label = wrapper.get('label')
    expect(input.attributes('id')).toBeTruthy()
    expect(label.attributes('for')).toBe(input.attributes('id'))
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(input.attributes('aria-describedby')).toBe(wrapper.get('[role="alert"]').attributes('id'))
  })
})
