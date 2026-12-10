// @vitest-environment happy-dom

import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import AccimapWaterfall from '../AccimapWaterfall.vue'

const layers = [
  { id: 'l6', levelId: 6, levelLabel: '政府政策与预算', color: '#dc2626', dataStatus: 'insufficient', nodes: [] },
  { id: 'l5', levelId: 5, levelLabel: '监管机构与协会', color: '#ea580c', dataStatus: 'insufficient', nodes: [] },
  { id: 'l4', levelId: 4, levelLabel: '企业管理', color: '#f59e0b', dataStatus: 'insufficient', nodes: [] },
  { id: 'l3', levelId: 3, levelLabel: '技术与运营管理', color: '#eab308', dataStatus: 'insufficient', nodes: [] },
  { id: 'l2', levelId: 2, levelLabel: '事故进展与人员活动', color: '#84cc16', dataStatus: 'insufficient', nodes: [] },
  {
    id: 'l1',
    levelId: 1,
    levelLabel: '设备与环境',
    color: '#3b82f6',
    dataStatus: 'available',
    nodes: [{
      id: 'n1',
      label: '物料控制失效',
      evidenceRefs: ['case:1:直接原因'],
      sourceField: '直接原因',
      validationStatus: 'research',
      caseIds: ['1']
    }]
  }
]

describe('AccimapWaterfall', () => {
  it('renders all six layers, evidence states and emits the selected node', async () => {
    const wrapper = mount(AccimapWaterfall, { props: { layers, compact: false } })

    expect(wrapper.findAll('[data-accimap-layer]')).toHaveLength(6)
    expect(wrapper.text()).toContain('政府政策与预算')
    expect(wrapper.text()).toContain('该层暂无充分案例证据')
    expect(wrapper.text()).toContain('物料控制失效')
    expect(wrapper.text()).toContain('case:1:直接原因')

    await wrapper.get('[data-node-id="n1"]').trigger('click')
    expect(wrapper.emitted('select-node')[0][0]).toEqual(expect.objectContaining({ id: 'n1' }))
  })
})
