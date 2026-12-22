// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import AccidentCurationQueuePanel from '../AccidentCurationQueuePanel.vue'
import { fetchCurationQueue } from '@/services/backendApi.js'

vi.mock('@/services/backendApi.js', () => ({
  fetchCurationQueue: vi.fn(async (query = {}) => ({
    total: 1,
    filter: query.reason || 'all',
    progress: {
      sampleCount: 516,
      queuedCount: 449,
      completeLayerCount: 7,
      completeLayerRate: 1.4,
      missingLayerCount: 509,
      missingIndirectCount: 430,
      gbOtherCount: 12
    },
    items: [
      {
        id: '28',
        accidentName: '反应釜爆炸事故',
        accidentType: '爆炸',
        layerCount: 1,
        sourceUrl: 'https://example.test/report.pdf',
        reasons: [query.reason === 'missing-layers' ? '缺少四层 AcciMap 覆盖' : '缺少间接原因']
      },
      {
        id: '41',
        accidentName: '储罐泄漏事故',
        accidentType: '泄漏',
        layerCount: 2,
        reasons: ['缺少间接原因']
      }
    ]
  })),
  fetchAccidentSnapshotStatus: vi.fn(async () => ({
    runtimeCount: 516,
    snapshotCount: 516,
    payloadMatch: true
  })),
  exportAccidentSnapshot: vi.fn(async () => ({ ok: true, nextStep: '请执行 data:sync' }))
}))

describe('AccidentCurationQueuePanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lists incomplete archives, shows progress, and emits the selected accident id', async () => {
    const wrapper = mount(AccidentCurationQueuePanel, { props: { modelValue: true, canEdit: true } })
    await flushPromises()
    expect(wrapper.text()).toContain('反应釜爆炸事故')
    expect(wrapper.text()).toContain('缺少间接原因')
    expect(wrapper.text()).toContain('样本 516')
    expect(wrapper.text()).toContain('四层覆盖 7')
    expect(wrapper.text()).toContain('回写正式快照')
    expect(wrapper.get('a.source-link').attributes('href')).toBe('https://example.test/report.pdf')
    await wrapper.get('li button').trigger('click')
    expect(wrapper.emitted('open-accident').at(-1)).toEqual(['28'])
  })

  it('filters the queue by missing four-layer coverage', async () => {
    const wrapper = mount(AccidentCurationQueuePanel, { props: { modelValue: true } })
    await flushPromises()
    const filterButton = wrapper.findAll('.filter-row button').find((node) => node.text() === '缺少四层覆盖')
    await filterButton.trigger('click')
    await flushPromises()
    expect(fetchCurationQueue).toHaveBeenCalledWith({ reason: 'missing-layers' })
    expect(wrapper.text()).toContain('缺少四层 AcciMap 覆盖')
  })

  it('searches the loaded queue and opens the next remaining item without filling labels', async () => {
    const wrapper = mount(AccidentCurationQueuePanel, { props: { modelValue: true, canEdit: true } })
    await flushPromises()
    expect(wrapper.text()).toContain('当前列出 2 条')
    await wrapper.get('input[aria-label="搜索待补全事故"]').setValue('储罐')
    expect(wrapper.text()).toContain('储罐泄漏事故')
    expect(wrapper.text()).not.toContain('反应釜爆炸事故')
    expect(wrapper.text()).toContain('当前列出 1 条')

    const nextButton = wrapper.findAll('button').find((node) => node.text() === '打开下一条')
    await nextButton.trigger('click')
    expect(wrapper.emitted('queue-session').at(-1)).toEqual([{
      ids: ['41'],
      currentId: '41',
      reason: 'all'
    }])
    expect(wrapper.emitted('open-accident').at(-1)).toEqual(['41'])
  })
})
