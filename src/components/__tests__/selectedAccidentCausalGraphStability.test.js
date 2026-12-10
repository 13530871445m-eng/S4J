// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import SelectedAccidentCausalGraph from '../SelectedAccidentCausalGraph.vue'

function tick() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

describe('SelectedAccidentCausalGraph stability', () => {
  it('does not recreate the Network when only evidence text changes', async () => {
    const network = {
      on: vi.fn(),
      off: vi.fn(),
      setOptions: vi.fn(),
      destroy: vi.fn()
    }
    const Network = vi.fn(function NetworkMock() { return network })
    const DataSet = vi.fn(function DataSetMock(items) { this.items = items })
    const loader = vi.fn(async () => ({ Network, DataSet }))
    const baseGraph = {
      nodes: [{ id: 'n1', label: '设备故障', type: 'condition', evidenceRefs: ['case:1'] }],
      edges: []
    }
    const wrapper = mount(SelectedAccidentCausalGraph, { props: { active: true, graph: baseGraph, networkLoader: loader } })
    await tick()
    expect(Network).toHaveBeenCalledOnce()

    await wrapper.setProps({
      graph: {
        nodes: [{ ...baseGraph.nodes[0], evidenceRefs: ['case:1', 'case:2'] }],
        edges: []
      }
    })
    await tick()

    expect(Network).toHaveBeenCalledOnce()
    expect(network.destroy).not.toHaveBeenCalled()
  })
})
