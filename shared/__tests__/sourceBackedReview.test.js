import { describe, expect, it } from 'vitest'
import {
  SOURCE_BACKED_APPLY_CONFIRM,
  assertSourceBackedApplyAllowed,
  mergeSourceBackedReview,
  pickSourceBackedApplyPatch
} from '../services/sourceBackedReview.js'

describe('source-backed review helpers', () => {
  const draftsDoc = {
    items: [{
      id: '9',
      accidentName: '乌兰泰安中毒事故',
      sourceUsed: 'https://www.mem.gov.cn/example',
      status: 'draft-partial',
      labels: {
        accimapCauses: [23, 25],
        直接原因: '未进行气体检测进入受限空间',
        间接原因: '',
        所在车间: '煤储运车间',
        管理措施: '加强受限空间管理'
      }
    }]
  }

  it('keeps measure suggestions out of the apply patch and unions existing causes', () => {
    const review = mergeSourceBackedReview({ draftsDoc })
    expect(review.counts.total).toBe(1)
    expect(review.items[0].applyPatch.管理措施).toBeUndefined()
    expect(pickSourceBackedApplyPatch(
      { 直接原因: '初步分析为硫化氢中毒，具体原因正在调查中。', accimapCauses: [24], 所在车间: '' },
      draftsDoc.items[0].labels
    )).toEqual({
      accimapCauses: [24, 23, 25],
      直接原因: '未进行气体检测进入受限空间',
      所在车间: '煤储运车间'
    })
  })

  it('accepts a source-named short workshop such as 三车间', () => {
    expect(pickSourceBackedApplyPatch(
      { 所在车间: '', accimapCauses: [27] },
      { 所在车间: '三车间', accimapCauses: [23] }
    )).toEqual({
      所在车间: '三车间',
      accimapCauses: [27, 23]
    })
  })

  it('does not overwrite a longer non-preliminary direct cause or an existing workshop', () => {
    expect(pickSourceBackedApplyPatch(
      {
        直接原因: '这是一段已经超过官方摘要并且来自完整调查报告的直接原因叙述，包含更多现场细节。',
        所在车间: '已有车间',
        accimapCauses: [27]
      },
      {
        直接原因: '官方摘要直接原因',
        所在车间: '煤储运车间',
        accimapCauses: [23]
      }
    )).toEqual({
      accimapCauses: [27, 23]
    })
  })

  it('keeps an existing indirect cause unless the draft marks a source-backed replacement', () => {
    expect(pickSourceBackedApplyPatch(
      { 间接原因: '企业培训不到位', accimapCauses: [15] },
      { 间接原因: '官方调查间接原因', accimapCauses: [11] }
    )).toEqual({
      accimapCauses: [15, 11]
    })
    expect(pickSourceBackedApplyPatch(
      { 间接原因: '内蒙古自治区阿拉善盟交通运输局监管不到位', accimapCauses: [13] },
      { 间接原因: '企业未落实安全生产主体责任', replaceIndirect: true, accimapCauses: [11] }
    )).toEqual({
      间接原因: '企业未落实安全生产主体责任',
      accimapCauses: [13, 11]
    })
    expect(pickSourceBackedApplyPatch(
      { 间接原因: '内蒙古自治区阿拉善盟经济技术开发区管委会未有效监督指导', accimapCauses: [13] },
      { clearIndirect: true }
    )).toEqual({
      间接原因: '',
      accimapCauses: [13]
    })
  })

  it('replaces a mismatched direct cause only when the draft marks a source-backed replacement', () => {
    expect(pickSourceBackedApplyPatch(
      { 直接原因: '这是一段已经超过官方摘要并且来自完整调查报告的直接原因叙述，包含更多现场细节。' },
      { 直接原因: '官方调查直接原因' }
    )).toEqual({})
    expect(pickSourceBackedApplyPatch(
      { 直接原因: '这是一段已经超过官方摘要并且来自完整调查报告的直接原因叙述，包含更多现场细节。' },
      { 直接原因: '官方调查直接原因', replaceDirect: true }
    )).toEqual({
      直接原因: '官方调查直接原因'
    })
  })

  it('clears an unsupported accident type only when the draft marks a source-backed clear', () => {
    expect(pickSourceBackedApplyPatch(
      { 事故类型: '释放/泄漏', accimapCauses: [27] },
      { accimapCauses: [23] }
    )).toEqual({
      accimapCauses: [27, 23]
    })
    expect(pickSourceBackedApplyPatch(
      { 事故类型: '释放/泄漏', accimapCauses: [27] },
      { clearType: true, accimapCauses: [23] }
    )).toEqual({
      事故类型: '',
      accimapCauses: [27, 23]
    })
  })

  it('replaces mismatched cause codes only when the draft marks a source-backed replacement', () => {
    expect(pickSourceBackedApplyPatch(
      { 间接原因: '内蒙古自治区阿拉善盟交通运输局监管不到位', accimapCauses: [13, 9, 6] },
      { 间接原因: '企业未落实安全生产主体责任', replaceIndirect: true, replaceCauses: true, accimapCauses: [24, 11, 7] }
    )).toEqual({
      间接原因: '企业未落实安全生产主体责任',
      accimapCauses: [24, 11, 7]
    })
  })

  it('refuses apply without confirm, reviewer, or when the record is heuristic', () => {
    const reviewItem = mergeSourceBackedReview({ draftsDoc }).items[0]
    const accident = { id: '9', 事故名称: '乌兰泰安中毒事故' }
    expect(() => assertSourceBackedApplyAllowed({
      confirm: '',
      reviewer: 'ming',
      accident,
      reviewItem
    })).toThrow(SOURCE_BACKED_APPLY_CONFIRM)
    expect(() => assertSourceBackedApplyAllowed({
      confirm: SOURCE_BACKED_APPLY_CONFIRM,
      reviewer: '',
      accident,
      reviewItem
    })).toThrow(/复核人/)
    expect(() => assertSourceBackedApplyAllowed({
      confirm: SOURCE_BACKED_APPLY_CONFIRM,
      reviewer: 'ming',
      accident: { ...accident, _backfillSource: 'heuristic-public' },
      reviewItem
    })).toThrow(/启发式回填/)
  })
})
