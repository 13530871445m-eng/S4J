import { describe, expect, it } from 'vitest'
import { Router } from '../routes/router.js'
import registerAccidents from '../routes/accidents.js'
import { DatabaseSync } from 'node:sqlite'
import { initializeAccidentCurationSchema } from '../services/workbench/accidentCurationSchema.js'
import { createAccidentCurationRepository } from '../services/workbench/accidentCurationRepository.js'
import { createInvestigationReport, createInvestigationReportDocx, createInvestigationReportPdf } from '../services/workbench/investigationReport.js'
import { SNAPSHOT_EXPORT_CONFIRM } from '../services/workbench/accidentSnapshotExport.js'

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
    getAccidentSnapshotStatus: () => ({ runtimeCount: 1, snapshotCount: 1, payloadMatch: true }),
    exportAccidentSnapshot: ({ confirm } = {}) => {
      if (confirm !== SNAPSHOT_EXPORT_CONFIRM) {
        throw new Error(`回写正式快照需要显式确认 ${SNAPSHOT_EXPORT_CONFIRM}。普通档案修订不会自动改写 accidents.json。`)
      }
      return { ok: true, count: 1, nextStep: '请执行 data:sync' }
    },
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
    expect(responses.at(-1).payload.progress.missingLayerCount).toBe(1)
    db.close()
  })

  it('filters the curation queue by missing four-layer coverage', async () => {
    const { router, responses, db } = createHarness()
    await invoke(router, 'GET', '/api/accidents/curation-queue?reason=missing-layers')
    expect(responses.at(-1).statusCode).toBe(200)
    expect(responses.at(-1).payload.filter).toBe('missing-layers')
    expect(responses.at(-1).payload.items[0].reasonKeys).toContain('missing-layers')
    db.close()
  })

  it('refuses heuristic backfill imports and snapshot export without the confirm token', async () => {
    const { router, responses, audits, db } = createHarness()
    await invoke(router, 'POST', '/api/accidents/import', {
      items: [{ id: 9, 事故名称: '回填记录', _backfillSource: 'heuristic-20260729' }]
    })
    expect(responses.at(-1).statusCode).toBe(400)
    expect(responses.at(-1).payload.message).toMatch(/启发式回填/)

    await invoke(router, 'POST', '/api/accidents/export-snapshot', { confirm: 'nope' })
    expect(responses.at(-1).statusCode).toBe(400)
    expect(audits.some((entry) => entry.action === 'accident.snapshot.export' && entry.outcome === 'failure')).toBe(true)

    await invoke(router, 'POST', '/api/accidents/export-snapshot', { confirm: SNAPSHOT_EXPORT_CONFIRM })
    expect(responses.at(-1).statusCode).toBe(200)
    expect(audits.some((entry) => entry.action === 'accident.snapshot.export' && entry.outcome === 'success')).toBe(true)
    db.close()
  })

  it('updates a measure through PUT and refuses to close it without a verify method', async () => {
    const { router, responses, accidentCuration, db } = createHarness()
    const created = accidentCuration.saveMeasure('28', {
      measureType: '工程技术',
      content: '更换安全阀',
      status: '待办'
    })
    await invoke(router, 'PUT', `/api/accidents/28/measures/${created.id}`, {
      measureType: '工程技术',
      content: '更换安全阀',
      status: '已闭环'
    })
    expect(responses.at(-1).statusCode).toBe(400)

    await invoke(router, 'PUT', `/api/accidents/28/measures/${created.id}`, {
      measureType: '工程技术',
      content: '更换安全阀',
      status: '已闭环',
      verifyMethod: '现场复查'
    })
    expect(responses.at(-1).statusCode).toBe(200)
    expect(responses.at(-1).payload.item.status).toBe('已闭环')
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
