// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import SpecialGasCausalGraph from '../SpecialGasCausalGraph.vue'

describe('special gas causal graph', () => {
  it('renders service nodes and exposes evidence actions', () => {
    const wrapper = mount(SpecialGasCausalGraph, { props: { graph: { nodes: [{ id: 'n-1', type: 'failure-mode', label: '泄漏', evidenceRefs: ['e-1'] }], edges: [] } } })
    expect(wrapper.text()).toContain('泄漏')
    expect(wrapper.find('button').exists()).toBe(true)
  })
})

