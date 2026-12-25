// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import SpecialGasCausalGraph from '../SpecialGasCausalGraph.vue'

describe('special gas causal graph', () => {
  it('renders service nodes and exposes evidence actions', () => {
    const wrapper = mount(SpecialGasCausalGraph, {
      props: {
        graph: {
          nodes: [{ id: 'n-1', type: 'failure-mode', label: '泄漏', evidenceRefs: ['e-1'] }],
          edges: []
        }
      }
    })
    expect(wrapper.text()).toContain('泄漏')
    expect(wrapper.find('button').exists()).toBe(true)
  })

  it('renders directed edges with arrow markers and Chinese relation labels', async () => {
    const wrapper = mount(SpecialGasCausalGraph, {
      props: {
        graph: {
          nodes: [
            { id: 'management:1', type: 'management', label: '管理复核', evidenceRefs: ['e-m'] },
            { id: 'equipment:1', type: 'equipment', label: '特气气柜', evidenceRefs: [] },
            { id: 'release:1', type: 'release', label: '泄漏源项', evidenceRefs: ['e-r'] },
            { id: 'consequence:1', type: 'consequence', label: '阈值后果', evidenceRefs: ['e-c'] }
          ],
          edges: [
            { source: 'management:1', target: 'equipment:1', relation: 'governs' },
            { source: 'equipment:1', target: 'release:1', relation: 'enables' },
            { source: 'release:1', target: 'consequence:1', relation: 'causes' }
          ]
        }
      }
    })

    expect(wrapper.find('marker#sg-causal-arrow').exists()).toBe(true)
    const edgePaths = wrapper.findAll('path.edge-path')
    expect(edgePaths).toHaveLength(3)
    expect(edgePaths[0].attributes('marker-end')).toBe('url(#sg-causal-arrow)')
    expect(wrapper.get('svg').attributes('data-edge-count')).toBe('3')
    expect(wrapper.text()).toContain('管控')
    expect(wrapper.text()).toContain('促成')
    expect(wrapper.text()).toContain('导致')

    await wrapper.findAll('.node-list button')[0].trigger('click')
    expect(wrapper.emitted('open-evidence')?.[0]).toEqual(['e-m'])
  })

  it('places detector and shutdown layers before consequence and clamps backward arcs inside SVG bounds', () => {
    const wrapper = mount(SpecialGasCausalGraph, {
      props: {
        graph: {
          nodes: [
            { id: 'detector:1', type: 'detector', label: '气体探测器', evidenceRefs: ['e-d'] },
            { id: 'shutdown:1', type: 'shutdown', label: '紧急切断阀', evidenceRefs: ['e-s'] },
            { id: 'consequence:1', type: 'consequence', label: '阈值后果', evidenceRefs: ['e-c'] }
          ],
          edges: [
            { source: 'detector:1', target: 'shutdown:1', relation: 'triggers' },
            { source: 'shutdown:1', target: 'consequence:1', relation: 'mitigates' },
            { source: 'consequence:1', target: 'detector:1', relation: 'detects' }
          ]
        }
      }
    })

    expect(wrapper.text()).toContain('气体探测')
    expect(wrapper.text()).toContain('紧急切断')
    expect(wrapper.text()).toContain('触发')

    const nodeGroups = wrapper.findAll('g.node-group')
    const xByClass = (cls) => {
      const transform = nodeGroups.find((g) => g.classes().includes(cls)).attributes('transform')
      return Number(transform.match(/translate\(([-\d.]+),/)[1])
    }
    expect(xByClass('node-group--detector')).toBeLessThan(xByClass('node-group--shutdown'))
    expect(xByClass('node-group--shutdown')).toBeLessThan(xByClass('node-group--consequence'))

    const backEdge = wrapper.get('[data-edge-source="consequence:1"][data-edge-target="detector:1"]')
    const pathD = backEdge.get('path.edge-path').attributes('d')
    const ctrlY = Number(pathD.match(/Q\s+[-\d.]+\s+([-\d.]+),/)[1])
    const pillY = Number(backEdge.get('rect.edge-label-bg').attributes('y'))
    expect(ctrlY).toBeGreaterThanOrEqual(24)
    expect(pillY).toBeGreaterThanOrEqual(0)
  })
})
