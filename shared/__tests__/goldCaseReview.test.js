import { describe, expect, it } from 'vitest'
import {
  GOLD_CASE_APPLY_CONFIRM,
  assertGoldCaseApplyAllowed,
  mergeGoldCaseReview,
  pickGoldCaseApplyPatch
} from '../services/goldCaseReview.js'

describe('gold-case review helpers', () => {
  const queue = {
    items: [{
      id: '23',
      accidentName: '硫酸储罐爆炸',
      accidentType: '爆炸',
      sourceUrl: 'https://example.test/original.pdf',
      currentArchive: { 间接原因: '' }
    }]
  }
  const labelsDoc = {
    items: [{
      id: '23',
      status: 'draft',
      confidence: 'high',
      sourceUsed: 'https://example.test/official.pdf',
      citations: [{ field: '直接原因', page: '3', quote: '违法违规电焊作业' }],
      labels: {
        accimapCauses: [24, 13],
        直接原因: '违法违规电焊作业',
        间接原因: '动火作业安全管理混乱',
        事故类型: '',
        管理措施: '加强动火审批',
        事故发生可能性L: null
      }
    }]
  }

  it('merges queue items with drafts and keeps unsupported fields empty', () => {
    const review = mergeGoldCaseReview({ queue, labelsDoc })
    expect(review.counts.total).toBe(1)
    expect(review.counts.appliedRuntime).toBe(0)
    expect(review.items[0].sourceUsed).toContain('official.pdf')
    expect(review.items[0].emptyFields).toContain('事故类型')
    expect(review.items[0].applyPatch).toEqual({
      accimapCauses: [24, 13],
      直接原因: '违法违规电焊作业',
      间接原因: '动火作业安全管理混乱'
    })
    expect(review.items[0].suggestionFields).toEqual(['管理措施'])
  })

  it('does not apply measure suggestions or empty fields', () => {
    expect(pickGoldCaseApplyPatch({
      直接原因: '原文直接原因',
      管理措施: '调查建议',
      事故类型: '',
      accimapCauses: []
    })).toEqual({ 直接原因: '原文直接原因' })
  })

  it('refuses apply without confirm, reviewer, or when the record is heuristic', () => {
    const reviewItem = mergeGoldCaseReview({ queue, labelsDoc }).items[0]
    const accident = { id: '23', 事故名称: '硫酸储罐爆炸' }

    expect(() => assertGoldCaseApplyAllowed({
      confirm: '',
      reviewer: 'ming',
      accident,
      reviewItem
    })).toThrow(GOLD_CASE_APPLY_CONFIRM)

    expect(() => assertGoldCaseApplyAllowed({
      confirm: GOLD_CASE_APPLY_CONFIRM,
      reviewer: '',
      accident,
      reviewItem
    })).toThrow(/复核人/)

    expect(() => assertGoldCaseApplyAllowed({
      confirm: GOLD_CASE_APPLY_CONFIRM,
      reviewer: 'ming',
      accident: { ...accident, _backfillSource: 'heuristic-public' },
      reviewItem
    })).toThrow(/启发式回填/)
  })
})
