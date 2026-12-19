import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { initializeAccidentCurationSchema } from '../services/workbench/accidentCurationSchema.js'
import { createAccidentCurationRepository } from '../services/workbench/accidentCurationRepository.js'
import { createInvestigationReportDocx, createInvestigationReportPdf } from '../services/workbench/investigationReport.js'

function createRepo() {
  const db = new DatabaseSync(':memory:')
  initializeAccidentCurationSchema(db)
  return { db, repo: createAccidentCurationRepository(db) }
}

describe('accident curation repository', () => {
  it('requires a verify method before a measure can be closed', () => {
    const { db, repo } = createRepo()
    expect(() => repo.saveMeasure('28', {
      measureType: '工程技术',
      content: '更换安全阀',
      status: '已闭环'
    })).toThrow(/验证方式/)

    const item = repo.saveMeasure('28', {
      measureType: '工程技术',
      content: '更换安全阀',
      status: '已闭环',
      verifyMethod: '现场复查'
    })
    expect(item.status).toBe('已闭环')
    expect(item.closedAt).toBeTruthy()
    expect(repo.listMeasures('28')).toHaveLength(1)
    db.close()
  })

  it('saves analysis sessions and five-why steps, then deletes artifacts with the accident', () => {
    const { db, repo } = createRepo()
    const session = repo.saveSession('28', { method: 'AcciMap', hypothesis: '屏障失效', conclusion: '需复核联锁' })
    const fiveWhy = repo.saveFiveWhy('28', [
      { question: '为什么发生？', answer: '超温' },
      { question: '为什么超温？', answer: '冷却中断' }
    ])
    expect(session.method).toBe('AcciMap')
    expect(fiveWhy.steps).toHaveLength(2)
    repo.deleteAccidentArtifacts('28')
    expect(repo.listSessions('28')).toEqual([])
    expect(repo.getFiveWhy('28').steps).toEqual([])
    db.close()
  })

  it('builds a six-section investigation docx from archive fields', async () => {
    const buffer = await createInvestigationReportDocx({
      accident: {
        id: '28',
        事故名称: '反应釜爆炸事故',
        事故类型: '爆炸',
        事故等级: '较大事故',
        直接原因: '加热过快',
        间接原因: '联锁失效'
      },
      measures: [{ measureType: '工程技术', status: '待办', content: '更换安全阀', responsible: '设备员', verifyMethod: '' }],
      fiveWhy: { steps: [{ order: 1, question: '为什么发生？', answer: '超温' }] },
      sessions: [{ method: 'AcciMap', conclusion: '先恢复联锁' }]
    })
    expect(Buffer.isBuffer(buffer) || buffer instanceof Uint8Array).toBe(true)
    expect(buffer.byteLength).toBeGreaterThan(1000)
  })

  it('builds a six-section investigation pdf with embedded Chinese text support', async () => {
    const buffer = await createInvestigationReportPdf({
      accident: {
        id: '28',
        事故名称: '反应釜爆炸事故',
        事故类型: '爆炸',
        事故等级: '较大事故',
        直接原因: '加热过快',
        间接原因: '联锁失效'
      },
      measures: [{ measureType: '工程技术', status: '待办', content: '更换安全阀', responsible: '设备员', verifyMethod: '' }],
      fiveWhy: { steps: [{ order: 1, question: '为什么发生？', answer: '超温' }] },
      sessions: [{ method: 'AcciMap', conclusion: '先恢复联锁' }]
    })
    expect(Buffer.isBuffer(buffer)).toBe(true)
    expect(buffer.subarray(0, 4).toString()).toBe('%PDF')
    expect(buffer.byteLength).toBeGreaterThan(1000)
    expect(buffer.includes(Buffer.from('NotoSansSC')) || buffer.toString('latin1').includes('FontFile')).toBe(true)
  })
})
