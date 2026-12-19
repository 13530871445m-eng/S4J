// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import AccidentCurationPanel from '../AccidentCurationPanel.vue'

vi.mock('@/services/backendApi.js', () => ({
  fetchAccidentDetail: vi.fn(async () => ({
    item: {
      id: '28',
      事故名称: '反应釜爆炸事故',
      事故类型: '爆炸',
      直接原因: '加热过快',
      间接原因: '',
      accimapCauses: [21]
    },
    measures: [],
    sessions: [],
    fiveWhy: { steps: [] }
  })),
  updateAccident: vi.fn(async () => ({ item: { id: '28' } })),
  saveAccidentFiveWhy: vi.fn(async () => ({ steps: [] })),
  saveAccidentMeasure: vi.fn(async () => ({ item: { id: 'm1' } })),
  saveAccidentSession: vi.fn(async () => ({ item: { id: 's1' } })),
  downloadInvestigationReport: vi.fn(async () => new Blob(['docx']))
}))

describe('AccidentCurationPanel', () => {
  it('loads archive fields and keeps editing disabled without data.edit', async () => {
    const wrapper = mount(AccidentCurationPanel, {
      props: { open: true, accidentId: '28', canEdit: false, canExport: true }
    })
    await flushPromises()
    expect(wrapper.get('input').element.value).toBe('反应釜爆炸事故')
    expect(wrapper.text()).toContain('档案闭环')
    expect(wrapper.find('input').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('导出 DOCX')
    expect(wrapper.text()).toContain('导出 PDF')
    expect(wrapper.text()).not.toContain('保存档案')
  })
})
