// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const validationApi = vi.hoisted(() => ({
  listValidationProjects: vi.fn(),
  listValidationReviewCases: vi.fn(),
  getValidationReviewPacket: vi.fn(),
  saveValidationReviewDecision: vi.fn()
}))

vi.mock('@/services/validationApi.js', () => validationApi)

import { useAccount } from '@/stores/account.js'
import AdvancedToolsWorkspace from '@/components/workbench/AdvancedToolsWorkspace.vue'
import ValidationReviewWorkspace from '../ValidationReviewWorkspace.vue'

const reviewCases = [
  { caseId: 'case-1', reviewOrder: 1, accidentName: '储罐泄漏事故', accidentType: '泄漏', selectionReason: 'dispute', reviewed: false },
  { caseId: 'case-2', reviewOrder: 2, accidentName: '反应釜爆炸事故', accidentType: '爆炸', selectionReason: 'sample', reviewed: true }
]

const basePacket = {
  projectId: 'project-1',
  caseId: 'case-1',
  rawCase: { 事故名称: '储罐泄漏事故', 事故类型: '泄漏', 直接原因: '法兰密封失效', 间接原因: '巡检不到位' },
  candidateRecords: [{ candidateId: 'C001', fields: { 事故名称: '同类储罐泄漏', 事故类型: '泄漏' } }],
  roundA: {
    informationSufficient: true,
    retrievalJudgments: [{ candidateId: 'C001', grade: 3, reason: '设备和失效模式一致', evidence: [{ field: '直接原因', quote: '法兰密封失效' }] }],
    trace: { nodes: [{ id: 'A1', levelId: 5, label: '法兰密封失效', reason: '原文直接原因', evidence: [{ field: '直接原因', quote: '法兰密封失效' }] }], edges: [] }
  },
  roundB: {
    informationSufficient: true,
    retrievalJudgments: [{ candidateId: 'C001', grade: 2, reason: '事故类型一致但工况信息不足', evidence: [{ field: '事故类型', quote: '泄漏' }] }],
    trace: { nodes: [{ id: 'B1', levelId: 2, label: '巡检不到位', reason: '原文间接原因', evidence: [{ field: '间接原因', quote: '巡检不到位' }] }], edges: [] }
  },
  differences: ['retrieval:C001:grade', 'trace:node-set'],
  reviewDecision: null,
  algorithmComparison: { rankedCandidates: [{ candidateId: 'C001', secret: '当前模型答案不得提前显示' }] }
}

function response(packet = basePacket) {
  return { packet, notice: 'AI 标注仅用于内部验证，不代表独立专业人员结论。' }
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  validationApi.listValidationProjects.mockResolvedValue({
    items: [{ id: 'project-1', status: 'annotations-complete', caseCount: 120, reviewCount: 1 }]
  })
  validationApi.listValidationReviewCases.mockResolvedValue({ items: reviewCases })
  validationApi.getValidationReviewPacket.mockResolvedValue(response())
  validationApi.saveValidationReviewDecision.mockResolvedValue({ decision: { id: 'decision-1' } })
})

describe('validation review workspace', () => {
  it('is asynchronously exposed only to roles with validation.annotate', async () => {
    const account = useAccount()
    account.applySession({ user: { id: 'viewer', roleId: 'viewer' }, permissions: ['validation.read'], csrfToken: 'csrf' })
    const viewer = mount(AdvancedToolsWorkspace)
    expect(viewer.text()).not.toContain('验证复核')

    setActivePinia(createPinia())
    useAccount().applySession({ user: { id: 'reviewer', roleId: 'reviewer' }, permissions: ['validation.read', 'validation.annotate'], csrfToken: 'csrf' })
    const reviewer = mount(AdvancedToolsWorkspace)
    expect(reviewer.text()).toContain('验证复核')
  })

  it('opens the selected review tool as a standalone detail view instead of below the tool grid', async () => {
    useAccount().applySession({
      user: { id: 'reviewer', roleId: 'reviewer' },
      permissions: ['validation.read', 'validation.annotate'],
      csrfToken: 'csrf'
    })
    const wrapper = mount(AdvancedToolsWorkspace)
    const button = wrapper.findAll('button').find((item) => item.text().includes('验证复核'))
    expect(button).toBeTruthy()

    await button.trigger('click')
    await flushPromises()

    expect(wrapper.find('.tool-grid').exists()).toBe(false)
    expect(wrapper.text()).toContain('返回高级工具')
    expect(wrapper.find('[data-testid="validation-review-workspace"]').exists()).toBe(true)
  })

  it('shows raw fields, exact evidence, two rounds, differences, and progress without model leakage', async () => {
    const wrapper = mount(ValidationReviewWorkspace)
    await flushPromises()

    expect(wrapper.text()).toContain('已复核 1 / 2')
    expect(wrapper.text()).toContain('储罐泄漏事故')
    expect(wrapper.text()).toContain('法兰密封失效')
    expect(wrapper.text()).toContain('巡检不到位')
    expect(wrapper.text()).toContain('第一轮标注')
    expect(wrapper.text()).toContain('第二轮标注')
    expect(wrapper.text()).toContain('retrieval:C001:grade')
    expect(wrapper.text()).toContain('AI 标注仅用于内部验证')
    expect(wrapper.text()).not.toContain('当前模型答案不得提前显示')
    expect(wrapper.findAll('[data-testid="round-column"]')).toHaveLength(2)
  })

  it('explains that review cannot start before both annotation rounds are complete', async () => {
    validationApi.listValidationReviewCases.mockResolvedValueOnce({ items: [] })
    const wrapper = mount(ValidationReviewWorkspace)
    await flushPromises()

    expect(wrapper.text()).toContain('双轮标注尚未完成')
    expect(wrapper.text()).toContain('完成 A、B 两轮盲标并通过导入校验后，复核清单才会生成')
    expect(wrapper.find('.review-layout').exists()).toBe(false)
  })

  it('offers all four decisions, requires a rationale, and reveals comparison only after save', async () => {
    const wrapper = mount(ValidationReviewWorkspace)
    await flushPromises()

    for (const decision of ['accept-a', 'accept-b', 'merge', 'insufficient']) {
      expect(wrapper.find(`[data-testid="decision-${decision}"]`).exists()).toBe(true)
    }
    expect(wrapper.get('[data-testid="submit-review"]').attributes()).toHaveProperty('disabled')

    await wrapper.get('[data-testid="decision-merge"]').setValue(true)
    await wrapper.get('[data-testid="review-rationale"]').setValue('两轮证据互补，需要合并。')
    expect(wrapper.find('[data-testid="merge-from-a"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="merge-from-b"]').exists()).toBe(true)
    await wrapper.get('[data-testid="merge-from-a"]').trigger('click')
    await wrapper.get('[data-testid="merge-notes"]').setValue('保留两轮均有原文支持的节点。')
    expect(wrapper.get('[data-testid="submit-review"]').attributes()).not.toHaveProperty('disabled')

    validationApi.getValidationReviewPacket.mockResolvedValueOnce(response({
      ...basePacket,
      reviewDecision: { id: 'decision-1', decision: 'merge', rationale: '两轮证据互补，需要合并。' },
      algorithmComparison: { rankedCandidates: [{ candidateId: 'C001', sources: ['bm25'] }] }
    }))
    await wrapper.get('[data-testid="submit-review"]').trigger('click')
    await flushPromises()

    expect(validationApi.saveValidationReviewDecision).toHaveBeenCalledWith('project-1', {
      caseId: 'case-1',
      decision: 'merge',
      rationale: '两轮证据互补，需要合并。',
      mergedAnnotation: {
        informationSufficient: true,
        insufficiencyReason: '',
        retrievalJudgments: basePacket.roundA.retrievalJudgments,
        trace: basePacket.roundA.trace,
        reviewNotes: '保留两轮均有原文支持的节点。'
      }
    })
    expect(wrapper.text()).toContain('模型对比（复核完成后显示）')
    expect(wrapper.text()).toContain('bm25')
  })

  it('supports previous/next buttons and left/right keyboard navigation', async () => {
    const wrapper = mount(ValidationReviewWorkspace)
    await flushPromises()

    await wrapper.get('[data-testid="validation-review-workspace"]').trigger('keydown', { key: 'ArrowRight' })
    await flushPromises()
    expect(validationApi.getValidationReviewPacket).toHaveBeenLastCalledWith('project-1', 'case-2')

    await wrapper.get('[data-testid="previous-case"]').trigger('click')
    await flushPromises()
    expect(validationApi.getValidationReviewPacket).toHaveBeenLastCalledWith('project-1', 'case-1')
  })
})
