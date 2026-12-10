// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import InterlockTimeline from '../InterlockTimeline.vue'

describe('special gas interlock timeline', () => {
  it('renders service order without sorting by label', () => {
    const events = [{ kind: 'leak-detected', timeSeconds: 2 }, { kind: 'alarm', timeSeconds: 3 }, { kind: 'shutdown-complete', timeSeconds: 6 }]
    const wrapper = mount(InterlockTimeline, { props: { events } })
    expect(wrapper.findAll('[data-event]').map((node) => node.attributes('data-event'))).toEqual(events.map((event) => event.kind))
  })
})

