import { describe, expect, it } from 'vitest'
import { Router } from '../routes/router.js'
import registerAccidents from '../routes/accidents.js'
import { DatabaseSync } from 'node:sqlite'
import { initializeAccidentCurationSchema } from '../services/workbench/accidentCurationSchema.js'
import { createAccidentCurationRepository } from '../services/workbench/accidentCurationRepository.js'
import { createInvestigationReport, createInvestigationReportDocx, createInvestigationReportPdf } from '../services/workbench/investigationReport.js'

function createHarness() {
  const accidents = new Map([
    ['28', { id: '28', 事故名称: '反应釜爆炸事故', 事故类型: '爆炸', 间接原因: '', accimapCauses: [] }]
  ])
  const db = new DatabaseSync(':memory:')
  initializeAccidentCurationSchema(db)
  const accidentCuration = createAccidentCurationRepository(db)
  const responses = []
  const attachments = []
  const audits = []
  const router = new Router()
  registerAccidents(router, {
    sendJson: (_res, statusCode, payload) => responses.push({ statusCode, payload }),
    sendAttachment: (_res, filename, buffer) => attachments.push({ filename, buffer }),
    readJsonBody: async (req) => req.body || {},
    getAllAccidents: () => [...accidents.values()],
    getAccidentById: (id) => accidents.get(String(id)) || null,
    updateAccident: (id, patch) => {
      const current = accidents.get(String(id))
      if (!current) return null
      const next = { ...current, ...patch, id: current.id }
      accidents.set(String(id), next)
      return next
    },
    deleteAccident: (id) => accidents.delete(String(id)),
    saveAccidents: () => ({ changed: true }),
    accidentCuration,
    createInvestigationReport,
    createInvestigationReportDocx,
    createInvestigationReportPdf,
    audit: { write: (entry) => audits.push(entry) }
  })
  return { router, responses, attachments, audits, accidents, accidentCuration, db }
}

async function invoke(router, method, pathname, body = {}) {
  const url = new URL(`http://localhost${pathname}`)
  const match = router.resolve(method, url.pathname)
  expect(match).not.toBeNull()
  await match.handler({ body, headers: {}, auth: { user: { id: 'u1', username: 'analyst' } } }, {}, url, match.params)
}

describe('accident curation routes', () => {
  it('returns the curation queue before treating the path as an accident id', async () => {
    const { router, responses, db } = createHarness()
    await invoke(router, 'GET', '/api/accidents/curation-queue')
    expect(responses.at(-1).statusCode).toBe(200)
    expect(responses.at(-1).payload.total).toBe(1)
    expect(responses.at(-1).payload.items[0].id).toBe('28')
    db.close()
  })

  it('updates an accident archive and records a measure', async () => {
    const { router, responses, audits, accidents, db } = createHarness()
    await invoke(router, 'PUT', '/api/accidents/28', { 间接原因: '联锁失效', accimapCauses: [21, 30] })
    expect(responses.at(-1).payload.item['间接原因']).toBe('联锁失效')
    expect(accidents.get('28').accimapCauses).toEqual([21, 30])

    await invoke(router, 'POST', '/api/accidents/28/measures', {
      measureType: '管理',
      content: '恢复巡检',
      status: '待办'
    })
    expect(responses.at(-1).payload.item.content).toBe('恢复巡检')
    expect(audits.some((entry) => entry.action === 'accident.update')).toBe(true)
    expect(audits.some((entry) => entry.action === 'accident.measure.save')).toBe(true)
    db.close()
  })

  it('exports an investigation report as a docx attachment', async () => {
    const { router, attachments, db } = createHarness()
    await invoke(router, 'POST', '/api/accidents/28/investigation-report')
    expect(attachments).toHaveLength(1)
    expect(attachments[0].filename).toContain('S4J_事故调查分析报告_28.docx')
    expect(attachments[0].buffer.byteLength).toBeGreaterThan(1000)
    db.close()
  })

  it('exports an investigation report as a pdf attachment', async () => {
    const { router, attachments, audits, db } = createHarness()
    await invoke(router, 'POST', '/api/accidents/28/investigation-report', { format: 'pdf' })
    expect(attachments).toHaveLength(1)
    expect(attachments[0].filename).toContain('S4J_事故调查分析报告_28.pdf')
    expect(attachments[0].buffer.subarray(0, 4).toString()).toBe('%PDF')
    expect(audits.some((entry) => entry.action === 'accident.report.investigation' && entry.details.format === 'pdf')).toBe(true)
    db.close()
  })
})
