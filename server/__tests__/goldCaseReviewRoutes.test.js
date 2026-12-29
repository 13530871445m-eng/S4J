import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { Router } from '../routes/router.js'
import registerGoldCases from '../routes/goldCases.js'
import { GOLD_CASE_APPLY_CONFIRM } from '../../shared/services/goldCaseReview.js'
import { initializeAuthSchema } from '../auth/schema.js'
import { initializeReviewArchiveSchema } from '../domains/specialGas/reviewArchiveSchema.js'
import { createReviewArchiveStore } from '../services/workbench/reviewArchiveStore.js'

function writeJson(filePath, payload) {
  writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
}

const tempDirs = []

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true })
  }
})

function createHarness({ heuristic = false, reviewArchiveStore = null } = {}) {
  mkdirSync(path.join(process.cwd(), 'tmp'), { recursive: true })
  const dir = mkdtempSync(path.join(process.cwd(), 'tmp', 'gold-case-review-'))
  tempDirs.push(dir)
  const queuePath = path.join(dir, 'gold-case-queue.json')
  const labelsPath = path.join(dir, 'gold-case-labels.json')
  writeJson(queuePath, {
    items: [{
      id: '23',
      accidentName: '硫酸储罐爆炸',
      accidentType: '爆炸',
      sourceUrl: 'https://example.test/original.pdf'
    }]
  })
  writeJson(labelsPath, {
    items: [{
      id: '23',
      status: 'draft',
      confidence: 'high',
      sourceUsed: 'https://example.test/official.pdf',
      labels: {
        accimapCauses: [24],
        直接原因: '违法违规电焊作业',
        间接原因: '动火作业安全管理混乱',
        管理措施: '加强动火审批'
      }
    }]
  })

  const accidents = new Map([
    ['23', {
      id: '23',
      事故名称: '硫酸储罐爆炸',
      事故类型: '爆炸',
      直接原因: '',
      间接原因: '',
      管理措施: '',
      accimapCauses: [],
      ...(heuristic ? { _backfillSource: 'heuristic-public' } : {})
    }]
  ])
  const responses = []
  const audits = []
  const router = new Router()
  registerGoldCases(router, {
    sendJson: (_res, statusCode, payload) => responses.push({ statusCode, payload }),
    readJsonBody: async (req) => req.body || {},
    getAccidentById: (id) => accidents.get(String(id)) || null,
    updateAccident: (id, patch) => {
      const current = accidents.get(String(id))
      if (!current) return null
      const next = { ...current, ...patch, id: current.id }
      accidents.set(String(id), next)
      return next
    },
    audit: { write: (entry) => audits.push(entry) },
    goldCaseQueuePath: queuePath,
    goldCaseLabelsPath: labelsPath,
    reviewArchiveStore
  })
  return { router, responses, audits, accidents, labelsPath }
}

async function invoke(router, method, pathname, body = {}) {
  const url = new URL(`http://localhost${pathname}`)
  const match = router.resolve(method, url.pathname)
  expect(match).not.toBeNull()
  await match.handler({ body, headers: {}, auth: { user: { id: 'u1', username: 'analyst' } } }, {}, url, match.params)
}

describe('gold-case review routes', () => {
  it('lists drafts with source links and empty fields', async () => {
    const { router, responses } = createHarness()
    await invoke(router, 'GET', '/api/gold-cases')
    expect(responses.at(-1).statusCode).toBe(200)
    expect(responses.at(-1).payload.items[0].sourceUsed).toContain('official.pdf')
    expect(responses.at(-1).payload.items[0].applyPatch.直接原因).toBe('违法违规电焊作业')
    expect(responses.at(-1).payload.items[0].applyPatch.管理措施).toBeUndefined()
  })

  it('refuses apply without the confirm token and does not change the runtime record', async () => {
    const { router, responses, accidents, audits } = createHarness()
    await invoke(router, 'POST', '/api/gold-cases/23/apply', { reviewer: 'ming' })
    expect(responses.at(-1).statusCode).toBe(400)
    expect(responses.at(-1).payload.message).toMatch(/APPLY_GOLD_CASE_LABELS/)
    expect(accidents.get('23').直接原因).toBe('')
    expect(audits.at(-1).outcome).toBe('failure')
  })

  it('applies only evidenced archive fields after explicit confirmation', async () => {
    const { router, responses, accidents, audits } = createHarness()
    await invoke(router, 'POST', '/api/gold-cases/23/apply', {
      confirm: GOLD_CASE_APPLY_CONFIRM,
      reviewer: 'ming'
    })
    expect(responses.at(-1).statusCode).toBe(200)
    expect(accidents.get('23').直接原因).toBe('违法违规电焊作业')
    expect(accidents.get('23').间接原因).toBe('动火作业安全管理混乱')
    expect(accidents.get('23').管理措施).toBe('')
    expect(accidents.get('23').accimapCauses).toEqual([24])
    expect(audits.at(-1)).toEqual(expect.objectContaining({
      action: 'gold-case.apply',
      outcome: 'success'
    }))
  })

  it('keeps apply successful when archive sync fails after labels are written', async () => {
    const reviewArchiveStore = { importGoldLabels() { throw new Error('archive unavailable') } }
    const { router, responses, accidents, audits } = createHarness({ reviewArchiveStore })
    await invoke(router, 'POST', '/api/gold-cases/23/apply', {
      confirm: GOLD_CASE_APPLY_CONFIRM,
      reviewer: 'ming'
    })
    expect(responses.at(-1).statusCode).toBe(200)
    expect(accidents.get('23').直接原因).toBe('违法违规电焊作业')
    expect(audits.some((item) => item.action === 'gold-case.archive' && item.outcome === 'failure')).toBe(true)
    expect(audits.at(-1)).toEqual(expect.objectContaining({ action: 'gold-case.apply', outcome: 'success' }))
  })

  it('archives applied gold-case labels into SQLite', async () => {
    const db = new DatabaseSync(':memory:')
    initializeAuthSchema(db)
    initializeReviewArchiveSchema(db)
    const reviewArchiveStore = createReviewArchiveStore(db)
    const { router, responses } = createHarness({ reviewArchiveStore })
    await invoke(router, 'POST', '/api/gold-cases/23/apply', {
      confirm: GOLD_CASE_APPLY_CONFIRM,
      reviewer: 'ming'
    })
    expect(responses.at(-1).statusCode).toBe(200)
    expect(reviewArchiveStore.listGold()[0]).toMatchObject({ id: '23', status: 'applied-runtime' })
    db.close()
  })

  it('refuses heuristic backfill records', async () => {
    const { router, responses, accidents } = createHarness({ heuristic: true })
    await invoke(router, 'POST', '/api/gold-cases/23/apply', {
      confirm: GOLD_CASE_APPLY_CONFIRM,
      reviewer: 'ming'
    })
    expect(responses.at(-1).statusCode).toBe(400)
    expect(responses.at(-1).payload.message).toMatch(/启发式回填/)
    expect(accidents.get('23').直接原因).toBe('')
  })
})
