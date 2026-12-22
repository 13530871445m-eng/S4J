// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import AccidentCurationPanel from '../AccidentCurationPanel.vue'
import { updateAccident, updateAccidentMeasure } from '@/services/backendApi.js'

vi.mock('@/services/backendApi.js', () => ({
  fetchAccidentDetail: vi.fn(async () => ({
    item: {
      id: '28',
      事故名称: '反应釜爆炸事故',
      事故类型: '爆炸',
      直接原因: '加热过快',
      间接原因: '',
      所在车间: '',
      事故发生可能性L: '',
      培训教育措施: '',
      车间级责任人: '',
      网址: 'https://example.test/report.pdf',
      accimapCauses: [21]
    },
    measures: [{
      id: 'm1',
      measureType: '工程技术',
      content: '更换安全阀',
      status: '待办',
      responsible: '设备员',
      verifyMethod: ''
    }],
    sessions: [],
    fiveWhy: { steps: [] }
  })),
  updateAccident: vi.fn(async () => ({ item: { id: '28' } })),
  saveAccidentFiveWhy: vi.fn(async () => ({ steps: [] })),
  saveAccidentMeasure: vi.fn(async () => ({ item: { id: 'm1' } })),
  updateAccidentMeasure: vi.fn(async () => ({ item: { id: 'm1', status: '整改中' } })),
  saveAccidentSession: vi.fn(async () => ({ item: { id: 's1' } })),
  downloadInvestigationReport: vi.fn(async () => new Blob(['docx'])),
  fetchGoldCase: vi.fn(async () => {
    throw new Error('not a gold case')
  })
}))

vi.mock('@/services/notify.js', () => ({
  notifyError: vi.fn(),
  notifySuccess: vi.fn()
}))

describe('AccidentCurationPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('loads archive fields and keeps editing disabled without data.edit', async () => {
    const wrapper = mount(AccidentCurationPanel, {
      props: { open: true, accidentId: '28', canEdit: false, canExport: true }
    })
    await flushPromises()
    expect(wrapper.get('input').element.value).toBe('反应釜爆炸事故')
    expect(wrapper.text()).toContain('档案闭环')
    expect(wrapper.text()).toContain('所在车间')
    expect(wrapper.text()).toContain('事故发生可能性L')
    expect(wrapper.text()).toContain('培训教育措施')
    expect(wrapper.text()).toContain('车间级责任人')
    expect(wrapper.find('input').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('导出 DOCX')
    expect(wrapper.text()).toContain('导出 PDF')
    expect(wrapper.text()).not.toContain('保存档案')
    expect(wrapper.get('a').attributes('href')).toBe('https://example.test/report.pdf')
    expect(wrapper.text()).toContain('打开原文')
  })

  it('saves remaining editable fields and updates measure status through the existing PUT API', async () => {
    const wrapper = mount(AccidentCurationPanel, {
      props: { open: true, accidentId: '28', canEdit: true, canExport: false }
    })
    await flushPromises()

    expect(wrapper.text()).toContain('所在车间')
    const saveButton = wrapper.findAll('button').find((node) => node.text() === '保存档案')
    await saveButton.trigger('click')
    await flushPromises()
    expect(updateAccident).toHaveBeenCalled()
    expect(updateAccident.mock.calls.at(-1)[1]).toEqual(expect.objectContaining({
      事故名称: '反应釜爆炸事故',
      所在车间: '',
      培训教育措施: '',
      车间级责任人: ''
    }))

    await wrapper.get('[data-measure-status="m1"]').setValue('整改中')
    await wrapper.get('[data-measure-update="m1"]').trigger('click')
    await flushPromises()
    expect(updateAccidentMeasure).toHaveBeenCalledWith('28', 'm1', expect.objectContaining({
      status: '整改中',
      content: '更换安全阀'
    }))
  })

  it('refuses to close a measure until a verify method is filled', async () => {
    const wrapper = mount(AccidentCurationPanel, {
      props: { open: true, accidentId: '28', canEdit: true, canExport: false }
    })
    await flushPromises()
    await wrapper.get('[data-measure-status="m1"]').setValue('已闭环')
    await wrapper.get('[data-measure-update="m1"]').trigger('click')
    await flushPromises()
    expect(updateAccidentMeasure).not.toHaveBeenCalled()
  })

  it('shows queue position and emits neighbor navigation without auto-filling fields', async () => {
    const wrapper = mount(AccidentCurationPanel, {
      props: {
        open: true,
        accidentId: '28',
        canEdit: true,
        canExport: false,
        queueIds: ['28', '41'],
        queueIndex: 0
      }
    })
    await flushPromises()
    expect(wrapper.text()).toContain('补全队列 1 / 2')
    expect(wrapper.text()).toContain('不会自动填写未核对字段')
    const nextButton = wrapper.findAll('button').find((node) => node.text() === '下一条')
    await nextButton.trigger('click')
    expect(wrapper.emitted('queue-next')).toHaveLength(1)
    expect(updateAccident).not.toHaveBeenCalled()
  })
})
