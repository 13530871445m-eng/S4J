import { describe, expect, it } from 'vitest'
import { buildEvidenceRecords } from '../services/workbench/evidenceService.js'
import { retrieveSimilarCases } from '../services/workbench/retrievalService.js'

const query = {
  id: 7,
  事故名称: '储罐区阀门泄漏事故',
  事故类型: '泄漏',
  工艺设备: '储罐阀门',
  直接原因: '阀门密封失效',
  间接原因: '检维修不到位',
  运营阶段: '正常运行'
}

const candidates = [
  query,
  {
    id: 8,
    事故名称: '储罐阀门泄漏',
    事故类型: '泄漏',
    工艺设备: '储罐阀门',
    直接原因: '密封垫片老化',
    间接原因: '检维修不到位',
    运营阶段: '正常运行'
  },
  {
    id: 9,
    事故名称: '反应釜超温爆炸',
    事故类型: '爆炸',
    工艺设备: '反应釜',
    直接原因: '温度失控',
    间接原因: '联锁失效',
    运营阶段: '开车'
  }
]

describe('workbench evidence and retrieval', () => {
  it('binds every extracted cause to its original case field', () => {
    const records = buildEvidenceRecords(query, { algorithmVersion: 'evidence-1.0.0' })

    expect(records).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'case:7:直接原因',
        sourceRef: 'case:7',
        sourceField: '直接原因',
        text: '阀门密封失效',
        caseIds: ['7'],
        extractionMethod: 'structured-field-v1'
      })
    ]))
    expect(records.every((record) => !Object.hasOwn(record, 'confidence'))).toBe(true)
  })

  it('labels fallback similarity as ranking scores rather than probabilities', async () => {
    const result = await retrieveSimilarCases(query, candidates, {
      runPythonService: null,
      limit: 5
    })

    expect(result.status).toBe('partial')
    expect(result.method).toBe('bm25+structured')
    expect(result.scoreKind).toBe('ranking-score')
    expect(result.items).toHaveLength(2)
    expect(result.items[0]).toMatchObject({ id: '8', rank: 1 })
    expect(result.items.every((item) => item.score >= 0 && item.score <= 1)).toBe(true)
    expect(JSON.stringify(result)).not.toMatch(/发生概率|occurrenceProbability/)
  })

  it('uses SBERT as one auditable ranking component when available', async () => {
    const result = await retrieveSimilarCases(query, candidates, {
      limit: 2,
      runPythonService: async (script, payload) => {
        expect(script).toBe('similarity_service.py')
        expect(payload.mode).toBe('encode')
        expect(Array.isArray(payload.texts)).toBe(true)
        // 实现内部 fullAccidents 顺序 = candidates([8,9]) 拼接 query([7])
        return {
          embeddings: [
            [0.92, 0.391923, 0], // id 8
            [0.08, 0.9968, 0], // id 9
            [1, 0, 0] // id 7 (query)
          ]
        }
      }
    })

    expect(result.status).toBe('research')
    expect(result.method).toBe('bm25+sbert+structured')
    expect(result.items[0]).toMatchObject({
      id: '8',
      scoreKind: 'ranking-score',
      components: expect.objectContaining({ sbert: 0.92 })
    })
  })

  it('keeps Python stack traces, local paths and decode damage out of user limitations', async () => {
    // 使用与前面用例不同的事故数据，避免命中第 3 个用例写入的 embeddings 缓存
    const errQuery = {
      id: 101,
      事故名称: '管道焊缝开裂泄漏',
      事故类型: '泄漏',
      工艺设备: '管道',
      直接原因: '焊接缺陷',
      间接原因: '无损检测缺失',
      运营阶段: '正常运行'
    }
    const errCandidates = [
      errQuery,
      { id: 102, 事故名称: '管道焊缝开裂', 事故类型: '泄漏', 工艺设备: '管道', 直接原因: '应力腐蚀', 间接原因: '检测缺失', 运营阶段: '正常运行' },
      { id: 103, 事故名称: '压缩机机械故障', 事故类型: '机械伤害', 工艺设备: '压缩机', 直接原因: '轴承损坏', 间接原因: '润滑不良', 运营阶段: '开车' }
    ]
    const result = await retrieveSimilarCases(errQuery, errCandidates, {
      limit: 2,
      runPythonService: async () => {
        throw new Error('Traceback (most recent call last): E:\\中文目录\\similarity_service.py\nJSONDecodeError: bad data �')
      }
    })

    expect(result.status).toBe('partial')
    expect(result.limitations).toContain('SBERT 服务暂不可用，当前排序已降级为 BM25 和结构化特征。')
    expect(result.limitations.join('\n')).not.toMatch(/Traceback|similarity_service\.py|JSONDecodeError|[A-Z]:\\|�/)
  })
})
