// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import SpecialGasResultSummary from '../SpecialGasResultSummary.vue'

describe('special gas result summary', () => {
  it('shows engineering units and status boundaries', () => {
    const wrapper = mount(SpecialGasResultSummary, { props: { run: { status: 'complete', result: { release: { massFlowKgS: .01 }, concentration: { roomPpm: [0, 120], releasedMassKg: [0, .1], massBalanceResidualKg: [0, 0] }, consequence: { thresholdCrossings: [] } } } } })
    expect(wrapper.text()).toContain('kg/s')
    expect(wrapper.text()).toContain('ppm')
    expect(wrapper.text()).toContain('已完成')
  })
})
