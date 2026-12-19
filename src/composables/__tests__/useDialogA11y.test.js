// @vitest-environment happy-dom
import { defineComponent, nextTick, ref, watch } from 'vue'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { useDialogA11y } from '../useDialogA11y.js'

const DialogHarness = defineComponent({
  props: { open: { type: Boolean, default: false } },
  emits: ['close'],
  setup(props, { emit }) {
    const openRef = ref(props.open)
    const containerRef = ref(null)
    watch(() => props.open, (value) => { openRef.value = value })
    useDialogA11y({
      openRef,
      containerRef,
      onClose: () => emit('close'),
      initialFocusSelector: '[data-initial]'
    })
    return { containerRef }
  },
  template: `
    <div>
      <button type="button" data-trigger>打开</button>
      <section v-if="open" ref="containerRef" role="dialog">
        <button type="button" data-initial>第一项</button>
        <button type="button" data-last>最后一项</button>
      </section>
    </div>
  `
})

describe('useDialogA11y', () => {
  it('focuses the initial control, traps tab, closes on escape, and restores focus', async () => {
    const wrapper = mount(DialogHarness, { props: { open: false } })
    document.body.appendChild(wrapper.element)
    const trigger = wrapper.get('[data-trigger]').element
    trigger.focus()
    await wrapper.setProps({ open: true })
    await nextTick()
    await nextTick()

    expect(document.activeElement).toBe(wrapper.get('[data-initial]').element)

    wrapper.get('[data-last]').element.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    expect(document.activeElement).toBe(wrapper.get('[data-initial]').element)

    wrapper.get('[data-initial]').element.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }))
    expect(document.activeElement).toBe(wrapper.get('[data-last]').element)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(wrapper.emitted('close')).toBeTruthy()

    await wrapper.setProps({ open: false })
    await nextTick()
    expect(document.activeElement).toBe(trigger)
    wrapper.unmount()
    wrapper.element.remove()
  })

  it('handles escape and tab only on the top dialog, and restores focus if that dialog unmounts', async () => {
    const trigger = document.createElement('button')
    trigger.type = 'button'
    document.body.appendChild(trigger)
    trigger.focus()
    const lower = mount(DialogHarness, { props: { open: false } })
    const upper = mount(DialogHarness, { props: { open: false } })
    document.body.appendChild(lower.element)
    document.body.appendChild(upper.element)
    let upperMounted = true
    try {
      await lower.setProps({ open: true })
      await nextTick()
      await nextTick()
      expect(document.activeElement).toBe(lower.get('[data-initial]').element)

      await upper.setProps({ open: true })
      await nextTick()
      await nextTick()
      expect(document.activeElement).toBe(upper.get('[data-initial]').element)

      upper.get('[data-last]').element.focus()
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
      expect(document.activeElement).toBe(upper.get('[data-initial]').element)

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      expect(upper.emitted('close')).toBeTruthy()
      expect(lower.emitted('close')).toBeFalsy()

      const lowerInitial = lower.get('[data-initial]').element
      upper.unmount()
      upperMounted = false
      expect(document.activeElement).toBe(lowerInitial)

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      expect(lower.emitted('close')).toHaveLength(1)
    } finally {
      lower.unmount()
      if (upperMounted) upper.unmount()
      trigger.remove()
    }
  })
})
