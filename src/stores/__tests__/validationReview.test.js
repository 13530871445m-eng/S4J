import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const validationApi = vi.hoisted(() => ({
  listValidationProjects: vi.fn(),
  listValidationReviewCases: vi.fn(),
  getValidationReviewPacket: vi.fn(),
  saveValidationReviewDecision: vi.fn()
}))

vi.mock('@/services/validationApi.js', () => validationApi)

import { useValidationReviewStore } from '../validationReview.js'

const projects = [{ id: 'project-1', status: 'annotations-complete', caseCount: 120, reviewCount: 1 }]
const cases = [
  { caseId: 'case-1', reviewOrder: 1, accidentName: '储罐泄漏', reviewed: false },
  { caseId: 'case-2', reviewOrder: 2, accidentName: '反应釜爆炸', reviewed: true }
]

function packet(caseId, reviewDecision = null) {
  return {
    packet: {
      projectId: 'project-1',
      caseId,
      rawCase: { 事故名称: caseId === 'case-1' ? '储罐泄漏' : '反应釜爆炸' },
      candidateRecords: [],
      roundA: { retrievalJudgments: [], trace: { nodes: [], edges: [] } },
      roundB: { retrievalJudgments: [], trace: { nodes: [], edges: [] } },
      differences: [],
      reviewDecision
    },
    notice: 'AI 标注仅用于内部验证，不代表独立专业人员结论。'
  }
}

describe('validation review store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    validationApi.listValidationProjects.mockResolvedValue({ items: projects })
    validationApi.listValidationReviewCases.mockResolvedValue({ items: cases })
    validationApi.getValidationReviewPacket.mockImplementation(async (_projectId, caseId) => packet(caseId))
    validationApi.saveValidationReviewDecision.mockResolvedValue({ decision: { id: 'decision-1' } })
  })

  it('loads the first available project and review packet with deterministic progress', async () => {
    const store = useValidationReviewStore()
    await store.loadProjects()

    expect(store.activeProjectId).toBe('project-1')
    expect(store.activeCaseId).toBe('case-1')
    expect(store.packet.caseId).toBe('case-1')
    expect(store.progress).toEqual({ reviewed: 1, total: 2, remaining: 1 })
  })

  it('moves between review cases without wrapping past either end', async () => {
    const store = useValidationReviewStore()
    await store.loadProjects()

    await store.moveCase(1)
    expect(store.activeCaseId).toBe('case-2')
    await store.moveCase(1)
    expect(store.activeCaseId).toBe('case-2')
    await store.moveCase(-1)
    expect(store.activeCaseId).toBe('case-1')
  })

  it('requires a decision and rationale before saving, then refreshes the immutable packet', async () => {
    const store = useValidationReviewStore()
    await store.loadProjects()

    await expect(store.submitDecision()).rejects.toThrow('请选择复核决定并填写复核理由。')
    expect(validationApi.saveValidationReviewDecision).not.toHaveBeenCalled()

    store.decisionDraft.decision = 'merge'
    store.decisionDraft.rationale = '两轮分别覆盖了直接原因与管理原因。'
    store.setMergeBase('a')
    store.decisionDraft.mergeNotes = '保留两轮均有原文支持的节点。'
    validationApi.getValidationReviewPacket.mockResolvedValueOnce(packet('case-1', {
      id: 'decision-1', decision: 'merge', rationale: store.decisionDraft.rationale
    }))

    await store.submitDecision()

    expect(validationApi.saveValidationReviewDecision).toHaveBeenCalledWith('project-1', {
      caseId: 'case-1',
      decision: 'merge',
      rationale: '两轮分别覆盖了直接原因与管理原因。',
      mergedAnnotation: {
        informationSufficient: true,
        insufficiencyReason: '',
        retrievalJudgments: [],
        trace: { nodes: [], edges: [] },
        reviewNotes: '保留两轮均有原文支持的节点。'
      }
    })
    expect(store.packet.reviewDecision).toMatchObject({ id: 'decision-1', decision: 'merge' })
    expect(store.reviewCases[0].reviewed).toBe(true)
  })

  it('does not enable merge submission for notes-only or invalid JSON payloads', async () => {
    const store = useValidationReviewStore()
    await store.loadProjects()
    store.decisionDraft.decision = 'merge'
    store.decisionDraft.rationale = '需要合并。'
    store.decisionDraft.mergeNotes = '说明。'

    expect(store.canSubmit).toBe(false)
    expect(store.mergeAnnotationError).toContain('完整')

    store.decisionDraft.mergeAnnotationText = '{invalid'
    expect(store.canSubmit).toBe(false)
    expect(store.mergeAnnotationError).toContain('JSON')
  })
})
