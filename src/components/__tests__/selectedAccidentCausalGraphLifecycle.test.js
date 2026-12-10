// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import SelectedAccidentCausalGraph from '../SelectedAccidentCausalGraph.vue'

describe('SelectedAccidentCausalGraph lifecycle', () => {
  it('does not load while hidden, caps data, fixes layout and destroys the Network instance', async () => {
    const handlers = {}
    const network = {
      on: vi.fn((event, handler) => { handlers[event] = handler }),
      off: vi.fn(),
      setOptions: vi.fn(),
      destroy: vi.fn()
    }
    const Network = vi.fn(function NetworkMock() { return network })
    const DataSet = vi.fn(function DataSetMock(items) { this.items = items })
    const loader = vi.fn(async () => ({ Network, DataSet }))
    const graph = {
      nodes: Array.from({ length: 30 }, (_, index) => ({ id: `n${index}`, label: `节点${index}`, type: 'condition' })),
      edges: Array.from({ length: 50 }, (_, index) => ({ id: `e${index}`, from: `n${index % 25}`, to: 'n0' }))
    }
    const wrapper = mount(SelectedAccidentCausalGraph, { props: { active: false, graph, networkLoader: loader } })
    expect(loader).not.toHaveBeenCalled()

    await wrapper.setProps({ active: true })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(loader).toHaveBeenCalledOnce()
    expect(DataSet.mock.calls[0][0]).toHaveLength(25)
    expect(DataSet.mock.calls[1][0]).toHaveLength(40)

    const options = Network.mock.calls[0][2]
    expect(options.physics).toMatchObject({ enabled: false })
    expect(options.layout).toMatchObject({
      hierarchical: expect.objectContaining({ enabled: true, direction: 'LR' })
    })

    handlers.dragStart?.()
    handlers.dragEnd?.()
    expect(network.setOptions).not.toHaveBeenCalledWith({ physics: true })

    wrapper.unmount()
    expect(network.destroy).toHaveBeenCalledOnce()
  })
})
