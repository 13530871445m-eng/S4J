import { describe, expect, it, vi } from 'vitest'

import { buildReverseTrace } from '../reverseTraceService.js'

describe('reverseTraceService', () => {
  it('normalizes semantic similarity scores so dissimilar cases do not surface as negative percentages', async () => {
    const allAccidents = [
      {
        id: 1,
        '事故名称': '反应釜爆炸事故',
        '事故类型': '爆炸',
        '工艺设备': '反应釜',
        '工艺操作': '升温',
        '运营阶段': '正常运行',
        '化工工艺': '氧化',
        accimapCauses: [27, 30]
      },
      {
        id: 2,
        '事故名称': '储罐泄漏事故',
        '事故类型': '泄漏',
        '工艺设备': '储罐',
        '工艺操作': '装卸',
        '运营阶段': '正常运行',
        '化工工艺': '储运',
        accimapCauses: [27]
      }
    ]

    const runPythonService = vi.fn(async (scriptName, payload) => {
      if (scriptName === 'similarity_service.py') {
        if (payload?.mode === 'encode') {
          // 复现原 matrix[-0.42, 0.67] 的钳制效果：cand1 相似、cand2 不相似
          if (payload.texts.length === 1) return { status: 'ok', embeddings: [[1, 0]] } // 查询文本
          return { status: 'ok', embeddings: [[0.67, 0.7422], [-0.42, 0.9074]] } // 全量 corpus（2 条）
        }
        return { status: 'ok', matrix: [[-0.42, 0.67]] }
      }
      throw new Error('skip-bn-for-test')
    })

    const result = await buildReverseTrace({
      '事故名称': '未知反应釜爆炸',
      '事故类型': '爆炸',
      '工艺设备': '反应釜',
      '工艺操作': '升温',
      '运营阶段': '正常运行',
      '化工工艺': '氧化'
    }, {
      runPythonService,
      getAllAccidents: () => allAccidents
    })

    expect(result.status).toBe('ok')
    expect(result.similarCases).toHaveLength(2)
    expect(result.similarCases.every((item) => item.score >= 0 && item.score <= 1)).toBe(true)
    expect(result.trace.topSimilarScore).toBeGreaterThanOrEqual(0)
  })
})
