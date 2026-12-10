// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import FmeaTable from '../FmeaTable.vue'
import LopaTable from '../LopaTable.vue'

describe('special gas assessment tables', () => {
  it('labels FMEA score as ranking rather than probability', () => {
    const wrapper = mount(FmeaTable, { props: { rows: [{ component: '阀门', rankingScore: 120, notProbability: true }] } })
    expect(wrapper.text()).toContain('排序分值')
    expect(wrapper.text()).not.toContain('事故概率')
  })

  it('shows non-quantifiable LOPA without inventing a number', () => {
    const wrapper = mount(LopaTable, { props: { result: { status: 'data-insufficient', mitigatedFrequencyPerYear: null, missing: ['启动事件频率'] } } })
    expect(wrapper.text()).toContain('不可定量')
    expect(wrapper.text()).toContain('启动事件频率')
    expect(wrapper.text()).not.toMatch(/0\.0+\/年/)
  })
})

