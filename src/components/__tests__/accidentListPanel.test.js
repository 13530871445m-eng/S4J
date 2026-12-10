// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import AccidentListPanel from '../AccidentListPanel.vue'

describe('AccidentListPanel', () => {
  it('supports keyboard selection and explicit server pagination', async () => {
    const wrapper = mount(AccidentListPanel, {
      props: {
        accidentType: '爆炸',
        items: [
          { id: '28', accidentName: '事故 28', accidentType: '爆炸', occurredAt: '2024.01.01', riskLevel: '重大风险', deaths: 2, injuries: 1, equipment: '反应釜' },
          { id: '29', accidentName: '事故 29', accidentType: '爆炸', occurredAt: '2023.01.01', riskLevel: '较大风险', deaths: 0, injuries: 2, equipment: '压缩机' }
        ],
        total: 80,
        hasMore: true,
        loading: false
      }
    })

    const rows = wrapper.findAll('[data-accident-row]')
    expect(rows).toHaveLength(2)
    await rows[0].trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('select')?.[0]).toEqual(['28'])

    await wrapper.get('[data-load-more]').trigger('click')
    expect(wrapper.emitted('load-more')).toHaveLength(1)
    expect(wrapper.text()).toContain('已显示 2 / 80')
  })
})
