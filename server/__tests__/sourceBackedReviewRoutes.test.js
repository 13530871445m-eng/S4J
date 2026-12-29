import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { Router } from '../routes/router.js'
import registerSourceBacked from '../routes/sourceBacked.js'
import { SOURCE_BACKED_APPLY_CONFIRM } from '../../shared/services/sourceBackedReview.js'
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
  const dir = mkdtempSync(path.join(process.cwd(), 'tmp', 'source-backed-review-'))
  tempDirs.push(dir)
  const draftsPath = path.join(dir, 'source-backed-drafts.json')
  writeJson(draftsPath, {
    items: [{
      id: '9',
      accidentName: '乌兰泰安中毒事故',
      status: 'draft-partial',
      sourceUsed: 'https://www.mem.gov.cn/example',
      labels: {
        accimapCauses: [23],
        直接原因: '未进行气体检测进入受限空间',
        管理措施: '加强受限空间管理'
      }
    }]
  })

  const accidents = new Map([
    ['9', {
      id: '9',
      事故名称: '乌兰泰安中毒事故',
      直接原因: '初步分析为硫化氢中毒，具体原因正在调查中。',
      间接原因: '',
      管理措施: '',
      accimapCauses: [],
      ...(heuristic ? { _backfillSource: 'heuristic-public' } : {})
    }]
  ])
  const responses = []
  const audits = []
  const router = new Router()
  registerSourceBacked(router, {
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
    sourceBackedDraftsPath: draftsPath,
    reviewArchiveStore
  })
  return { router, responses, audits, accidents }
}

async function invoke(router, method, pathname, body = {}) {
  const url = new URL(`http://localhost${pathname}`)
  const match = router.resolve(method, url.pathname)
  expect(match).not.toBeNull()
  await match.handler({ body, headers: {}, auth: { user: { id: 'u1', username: 'analyst' } } }, {}, url, match.params)
}

describe('source-backed review routes', () => {
  it('lists drafts without exposing measure suggestions as apply fields', async () => {
    const { router, responses } = createHarness()
    await invoke(router, 'GET', '/api/source-backed-drafts')
    expect(responses.at(-1).statusCode).toBe(200)
    expect(responses.at(-1).payload.items[0].applyPatch.直接原因).toBe('未进行气体检测进入受限空间')
    expect(responses.at(-1).payload.items[0].applyPatch.管理措施).toBeUndefined()
  })

  it('refuses apply without the confirm token', async () => {
    const { router, responses, accidents } = createHarness()
    await invoke(router, 'POST', '/api/source-backed-drafts/9/apply', { reviewer: 'ming' })
    expect(responses.at(-1).statusCode).toBe(400)
    expect(responses.at(-1).payload.message).toMatch(/APPLY_SOURCE_BACKED_LABELS/)
    expect(accidents.get('9').直接原因).toMatch(/初步分析/)
  })

  it('applies only evidenced archive fields after explicit confirmation', async () => {
    const { router, responses, accidents, audits } = createHarness()
    await invoke(router, 'POST', '/api/source-backed-drafts/9/apply', {
      confirm: SOURCE_BACKED_APPLY_CONFIRM,
      reviewer: 'ming'
    })
    expect(responses.at(-1).statusCode).toBe(200)
    expect(accidents.get('9').直接原因).toBe('未进行气体检测进入受限空间')
    expect(accidents.get('9').管理措施).toBe('')
    expect(accidents.get('9').accimapCauses).toEqual([23])
    expect(audits.at(-1)).toEqual(expect.objectContaining({
      action: 'source-backed.apply',
      outcome: 'success'
    }))
  })

  it('keeps apply successful when archive sync fails after drafts are written', async () => {
    const reviewArchiveStore = { importSourceDrafts() { throw new Error('archive unavailable') } }
    const { router, responses, accidents, audits } = createHarness({ reviewArchiveStore })
    await invoke(router, 'POST', '/api/source-backed-drafts/9/apply', {
      confirm: SOURCE_BACKED_APPLY_CONFIRM,
      reviewer: 'ming'
    })
    expect(responses.at(-1).statusCode).toBe(200)
    expect(accidents.get('9').直接原因).toBe('未进行气体检测进入受限空间')
    expect(audits.some((item) => item.action === 'source-backed.archive' && item.outcome === 'failure')).toBe(true)
    expect(audits.at(-1)).toEqual(expect.objectContaining({ action: 'source-backed.apply', outcome: 'success' }))
  })

  it('archives applied source-backed drafts into SQLite', async () => {
    const db = new DatabaseSync(':memory:')
    initializeAuthSchema(db)
    initializeReviewArchiveSchema(db)
    const reviewArchiveStore = createReviewArchiveStore(db)
    const { router, responses } = createHarness({ reviewArchiveStore })
    await invoke(router, 'POST', '/api/source-backed-drafts/9/apply', {
      confirm: SOURCE_BACKED_APPLY_CONFIRM,
      reviewer: 'ming'
    })
    expect(responses.at(-1).statusCode).toBe(200)
    expect(reviewArchiveStore.listSource()[0]).toMatchObject({ id: '9', status: 'applied-runtime' })
    db.close()
  })

  it('refuses heuristic backfill records', async () => {
    const { router, responses, accidents } = createHarness({ heuristic: true })
    await invoke(router, 'POST', '/api/source-backed-drafts/9/apply', {
      confirm: SOURCE_BACKED_APPLY_CONFIRM,
      reviewer: 'ming'
    })
    expect(responses.at(-1).statusCode).toBe(400)
    expect(responses.at(-1).payload.message).toMatch(/启发式回填/)
    expect(accidents.get('9').直接原因).toMatch(/初步分析/)
  })
})
