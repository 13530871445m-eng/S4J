// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import GoldCaseReviewPanel from '../GoldCaseReviewPanel.vue'
import { applyGoldCaseLabels } from '@/services/backendApi.js'

vi.mock('@/services/backendApi.js', () => ({
  fetchGoldCases: vi.fn(async () => ({
    available: true,
    counts: { total: 2, draft: 1, draftPartial: 0, blocked: 1, unlabeled: 0, appliedRuntime: 0 },
    items: [
      {
        id: '23',
        accidentName: '硫酸储罐爆炸',
        accidentType: '爆炸',
        sourceUrl: 'https://example.test/original.pdf',
        sourceUsed: 'https://example.test/official.pdf',
        sourceKind: 'official-pdf-alternate',
        status: 'draft',
        confidence: 'high',
        blockedReason: '',
        citations: [{ field: '直接原因', page: '3', quote: '违法违规电焊作业' }],
        labels: {
          直接原因: '违法违规电焊作业',
          间接原因: '动火作业安全管理混乱',
          事故类型: '',
          所在车间: '',
          accimapCauses: [24],
          notes: '事故类型留空。',
          sourceExcerpt: '违法违规电焊作业'
        },
        emptyFields: ['事故类型', '所在车间'],
        applyPatch: { 直接原因: '违法违规电焊作业', 间接原因: '动火作业安全管理混乱', accimapCauses: [24] },
        suggestionFields: ['管理措施']
      },
      {
        id: '166',
        accidentName: '非法炼油窝点爆炸',
        status: 'blocked',
        confidence: '',
        sourceUrl: 'https://example.test/missing.pdf',
        blockedReason: '无法核对原文，保持未标注。',
        labels: { 直接原因: '', accimapCauses: [] },
        emptyFields: ['直接原因'],
        applyPatch: {},
        citations: []
      }
    ]
  })),
  applyGoldCaseLabels: vi.fn(async () => ({ nextStep: '普通回写只更新运行库。' }))
}))

vi.mock('@/services/notify.js', () => ({
  notifyError: vi.fn(),
  notifySuccess: vi.fn()
}))

describe('GoldCaseReviewPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows source links, draft fields and empty fields without applying labels', async () => {
    const wrapper = mount(GoldCaseReviewPanel, { props: { modelValue: true, canEdit: true } })
    await flushPromises()
    expect(wrapper.text()).toContain('硫酸储罐爆炸')
    expect(wrapper.text()).toContain('违法违规电焊作业')
    expect(wrapper.text()).toContain('事故类型')
    expect(wrapper.text()).toContain('打开核对原文')
    expect(wrapper.get('a[href="https://example.test/official.pdf"]').exists()).toBe(true)
    expect(applyGoldCaseLabels).not.toHaveBeenCalled()
  })

  it('requires a reviewer before applying and does not apply blocked cases', async () => {
    const wrapper = mount(GoldCaseReviewPanel, { props: { modelValue: true, canEdit: true } })
    await flushPromises()
    const applyButton = wrapper.findAll('button').find((node) => node.text() === '确认回写运行库')
    expect(applyButton.attributes('disabled')).toBeDefined()

    await wrapper.get('input[aria-label="复核人"]').setValue('ming')
    expect(applyButton.attributes('disabled')).toBeUndefined()

    const blocked = wrapper.findAll('li button').find((node) => node.text().includes('166'))
    await blocked.trigger('click')
    expect(wrapper.text()).toContain('无法核对原文')
    expect(wrapper.findAll('button').find((node) => node.text() === '确认回写运行库').attributes('disabled')).toBeDefined()
    expect(applyGoldCaseLabels).not.toHaveBeenCalled()
  })
})
