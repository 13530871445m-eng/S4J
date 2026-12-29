// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import InterlockTradeoffSimulator from '../InterlockTradeoffSimulator.vue'

describe('interlock tradeoff simulator', () => {
  it('renders voting candidates and recommended scan', () => {
    const wrapper = mount(InterlockTradeoffSimulator, {
      props: {
        runId: 'run-1',
        tradeoff: {
          recommended: { voting: '1oo2', detectorLocation: 'cabinet-exhaust', tripTimeSeconds: 2, spuriousTripScore: 0.55, missedTrip: false },
          candidates: [{ voting: '1oo2', detectorLocation: 'cabinet-exhaust', tripTimeSeconds: 2, spuriousTripScore: 0.55, missedTrip: false }]
        }
      }
    })
    expect(wrapper.text()).toContain('联锁权衡推演')
    expect(wrapper.text()).toContain('1oo2')
    expect(wrapper.get('#tradeoff-voting').element.value).toBe('1oo2')
  })
})
