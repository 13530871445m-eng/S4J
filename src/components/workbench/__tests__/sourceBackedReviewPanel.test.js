// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import SourceBackedReviewPanel from '../SourceBackedReviewPanel.vue'
import { applySourceBackedLabels } from '@/services/backendApi.js'

vi.mock('@/services/backendApi.js', () => ({
  fetchSourceBackedDrafts: vi.fn(async () => ({
    available: true,
    counts: { total: 1, draftPartial: 1, appliedRuntime: 0 },
    items: [{
      id: '9',
      accidentName: '乌兰泰安中毒事故',
      sourceUsed: 'https://www.mem.gov.cn/example',
      sourceKind: 'official-mem-monthly',
      status: 'draft-partial',
      confidence: 'high',
      citations: [{ field: '直接原因', page: 'https://www.mem.gov.cn/example', quote: '未进行气体检测进入受限空间' }],
      labels: {
        直接原因: '未进行气体检测进入受限空间',
        间接原因: '',
        事故类型: '',
        所在车间: '煤储运车间',
        accimapCauses: [23, 25],
        notes: '间接原因留空。',
        replaceDirect: true,
        sourceExcerpt: '未进行气体检测进入受限空间'
      },
      applyPatch: { 直接原因: '未进行气体检测进入受限空间', accimapCauses: [23, 25], 所在车间: '煤储运车间' }
    }]
  })),
  applySourceBackedLabels: vi.fn(async () => ({ nextStep: '原文补档回写只更新运行库。' }))
}))

vi.mock('@/services/notify.js', () => ({
  notifyError: vi.fn(),
  notifySuccess: vi.fn()
}))

describe('SourceBackedReviewPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows official source excerpts without applying labels', async () => {
    const wrapper = mount(SourceBackedReviewPanel, { props: { modelValue: true, canEdit: true } })
    await flushPromises()
    expect(wrapper.text()).toContain('乌兰泰安中毒事故')
    expect(wrapper.text()).toContain('未进行气体检测进入受限空间')
    expect(wrapper.text()).toContain('按原文替换错配直接原因')
    expect(wrapper.get('a[href="https://www.mem.gov.cn/example"]').exists()).toBe(true)
    expect(applySourceBackedLabels).not.toHaveBeenCalled()
  })

  it('requires a reviewer before applying', async () => {
    const wrapper = mount(SourceBackedReviewPanel, { props: { modelValue: true, canEdit: true } })
    await flushPromises()
    const applyButton = wrapper.findAll('button').find((node) => node.text() === '确认回写运行库')
    expect(applyButton.attributes('disabled')).toBeDefined()
    await wrapper.get('input[aria-label="复核人"]').setValue('ming')
    expect(applyButton.attributes('disabled')).toBeUndefined()
    expect(applySourceBackedLabels).not.toHaveBeenCalled()
  })
})
