import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { initializeAuthSchema } from '../auth/schema.js'
import { initializeReviewArchiveSchema, REVIEW_ARCHIVE_SCHEMA_VERSION } from '../domains/specialGas/reviewArchiveSchema.js'
import { createReviewArchiveStore } from '../services/workbench/reviewArchiveStore.js'
import { archiveFromPack, buildKnowledgePack, compareKnowledgePackCatalogs, readKnowledgePack, readZipEntryBounded } from '../domains/specialGas/knowledgePack.js'
import { createSpecialGasCopilotService } from '../domains/specialGas/copilotService.js'
import { createSpecialGasReportPdf } from '../domains/specialGas/reports/reportPdf.js'
import { renderConcentrationPng } from '../domains/specialGas/reports/concentrationPng.js'
import { createSpecialGasReportDocx } from '../domains/specialGas/reports/reportExport.js'
import AdmZip from 'adm-zip'

const tempDirs = []
afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop(), { recursive: true, force: true })
})

describe('P2 runtime deliverables', () => {
  it('roundtrips an empty-archive knowledge pack without hash drift', () => {
    const db = new DatabaseSync(':memory:')
    initializeAuthSchema(db)
    expect(initializeReviewArchiveSchema(db).appliedVersions).toEqual([REVIEW_ARCHIVE_SCHEMA_VERSION])
    const store = createReviewArchiveStore(db)
    const exported = buildKnowledgePack({ archive: store.exportSnapshot() })
    const parsed = readKnowledgePack(exported.buffer)
    store.importSnapshot(archiveFromPack(parsed))
    const again = buildKnowledgePack({ archive: store.exportSnapshot() })
    expect(readKnowledgePack(again.buffer).files['catalogs/materials.json'].some((item) => item.id === 'phosphine-v1')).toBe(true)
    expect(store.exportSnapshot().gold).toEqual([])
    db.close()
  })

  it('keeps copilot on loopback mock and requires human approval before write', async () => {
    const calls = []
    const fetchImpl = async (url, options = {}) => {
      calls.push({ url, method: options.method || 'GET' })
      if (String(url).includes('/api/tags')) return { ok: true, json: async () => ({ models: [{ name: 'qwen2.5:7b' }] }) }
      return { ok: true, json: async () => ({ response: '保持 candidate，等待人工审批。' }) }
    }
    const copilot = createSpecialGasCopilotService({ fetchImpl })
    const status = await copilot.discover()
    expect(status.available).toBe(true)
    expect(status.cloudBlocked).toBe(true)
    expect(calls.every((item) => String(item.url).startsWith('http://127.0.0.1:11434'))).toBe(true)
    const draft = await copilot.chat({ prompt: '解释 AEGL-1 NR', runId: 'run-1' })
    expect(draft.status).toBe('pending-approval')
    expect(() => copilot.approve({ draftId: draft.id, reviewer: 'ming' })).toThrowError(expect.objectContaining({ code: 'COPILOT_APPROVAL_REQUIRED' }))
    expect(copilot.approve({ draftId: draft.id, reviewer: 'ming', confirm: 'APPROVE_COPILOT_WRITE' }).status).toBe('approved')
  })

  it('embeds a PNG concentration chart into DOCX and PDF reports', async () => {
    const png = renderConcentrationPng({
      series: [{ timeSeconds: 0, cabinetPpm: 0, roomPpm: 0 }, { timeSeconds: 2, cabinetPpm: 12, roomPpm: 1 }],
      events: [{ timeSeconds: 2, kind: 'alarm' }]
    })
    expect(png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true)
    const fixture = {
      run: { id: 'run-1', status: 'complete', modelVersion: 'special-gas-v2', inputHash: 'h', resultHash: 'r', result: { sourceType: 'simulation', release: { mode: 'two-phase', massFlowKgS: 0.01 }, concentration: { roomPpm: [0, 1], cabinetPpm: [0, 12] }, interlock: { events: [] }, fmea: { rows: [] }, hazop: { deviations: [] }, lopa: {}, limitations: ['研究级'] } },
      scenario: { id: 's-1', input: { telemetry: { sourceType: 'simulation' } } },
      evidence: [],
      models: [],
      sources: [],
      chartPng: png
    }
    const docx = await createSpecialGasReportDocx(fixture)
    const zip = new AdmZip(docx)
    expect(zip.getEntries().some((entry) => entry.entryName.startsWith('word/media/'))).toBe(true)
    const pdf = await createSpecialGasReportPdf(fixture)
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF')
    const partial = await createSpecialGasReportPdf({ ...fixture, sections: ['scenario'] })
    expect(partial.subarray(0, 4).toString()).toBe('%PDF')
    expect(partial.length).toBeLessThan(pdf.length)
  })

  it('rejects incomplete knowledge packs and does not treat missing archive files as empty replacement', () => {
    const exported = buildKnowledgePack({ archive: { gold: [{ id: 'g1', status: 'draft', payload: { id: 'g1' } }], source: [], meta: [] } })
    const zip = new AdmZip(exported.buffer)
    zip.deleteFile('archive/gold.json')
    expect(() => readKnowledgePack(zip.toBuffer())).toThrowError(expect.objectContaining({ code: 'S4JPACK_FILE_MISSING' }))
    expect(() => archiveFromPack({ files: { 'archive/source.json': [], 'archive/meta.json': [] } })).toThrowError(expect.objectContaining({ code: 'S4JPACK_ARCHIVE_REQUIRED' }))
  })

  it('guards knowledge pack imports against zip-slip paths and compares catalogs without applying them', () => {
    expect(() => readKnowledgePack(Buffer.alloc(0))).toThrowError(expect.objectContaining({ code: 'S4JPACK_EMPTY' }))
    const exported = buildKnowledgePack({ archive: { gold: [], source: [], meta: [] } })
    const zip = new AdmZip(exported.buffer)
    const manifest = JSON.parse(zip.readAsText('manifest.json'))
    manifest.files['../evil.json'] = manifest.files['archive/meta.json']
    zip.updateFile('manifest.json', Buffer.from(JSON.stringify(manifest), 'utf8'))
    expect(() => readKnowledgePack(zip.toBuffer())).toThrowError(expect.objectContaining({ code: 'S4JPACK_INVALID_PATH' }))
    const parsed = readKnowledgePack(exported.buffer)
    const catalogs = compareKnowledgePackCatalogs(parsed)
    expect(catalogs.matched).toBe(true)
    expect(catalogs.applied).toBe(false)
    const tampered = { ...parsed, files: { ...parsed.files, 'catalogs/materials.json': [{ id: 'fake' }] } }
    expect(compareKnowledgePackCatalogs(tampered)).toMatchObject({ matched: false, mismatches: ['catalogs/materials.json'], applied: false })
  })

  it('caps decompressed entry output regardless of declared header sizes', () => {
    const zip = new AdmZip()
    zip.addFile('bomb.json', Buffer.alloc(3 * 1024 * 1024, 0x41))
    const reopened = new AdmZip(zip.toBuffer())
    expect(() => readZipEntryBounded(reopened, 'bomb.json', 1024)).toThrowError(expect.objectContaining({ code: 'S4JPACK_TOO_LARGE' }))
    const full = readZipEntryBounded(reopened, 'bomb.json', 4 * 1024 * 1024)
    expect(full.length).toBe(3 * 1024 * 1024)
    expect(readZipEntryBounded(reopened, 'missing.json', 1024)).toBeNull()
  })

  it('migrates review JSON only once and writes imported packs back to JSON', () => {
    mkdirSync(path.join(process.cwd(), 'tmp'), { recursive: true })
    const dir = mkdtempSync(path.join(process.cwd(), 'tmp', 'review-archive-'))
    tempDirs.push(dir)
    const goldLabelsPath = path.join(dir, 'gold-case-labels.json')
    const sourceDraftsPath = path.join(dir, 'source-backed-drafts.json')
    writeFileSync(goldLabelsPath, `${JSON.stringify({ items: [{ id: '23', status: 'draft' }] }, null, 2)}\n`)
    writeFileSync(sourceDraftsPath, `${JSON.stringify({ items: [{ id: '9', status: 'draft-partial' }] }, null, 2)}\n`)
    const db = new DatabaseSync(':memory:')
    initializeAuthSchema(db)
    initializeReviewArchiveSchema(db)
    const store = createReviewArchiveStore(db)
    expect(store.migrateFromJson({ goldLabelsPath, sourceDraftsPath })).toEqual({ gold: 1, source: 1 })
    db.exec('DELETE FROM gold_case_archive; DELETE FROM source_backed_archive;')
    expect(store.migrateFromJson({ goldLabelsPath, sourceDraftsPath })).toEqual({ gold: 0, source: 0 })
    expect(store.listGold()).toEqual([])
    store.importSnapshot({ gold: [{ id: 'pack-1', status: 'applied-runtime', payload: { id: 'pack-1', status: 'applied-runtime' } }], source: [], meta: [] })
    store.persistSnapshotToJson({ goldLabelsPath, sourceDraftsPath })
    expect(JSON.parse(readFileSync(goldLabelsPath, 'utf8')).items[0].id).toBe('pack-1')
    db.close()
  })
})
