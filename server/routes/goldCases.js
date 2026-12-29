import { existsSync, readFileSync } from 'node:fs'
import { sanitizeRecordId } from '../security/dataPaths.js'
import {
  applyGoldCaseLabels,
  getGoldCaseReviewItem,
  loadGoldCaseReview,
  resolveGoldCaseLabelsPath
} from '../services/workbench/goldCaseReview.js'

function requestId(req) {
  return String(req.headers?.['x-request-id'] || '')
}

function writeAudit(audit, req, entry) {
  if (!audit?.write) return
  audit.write({
    userId: req.auth?.user?.id || null,
    username: req.auth?.user?.username || '',
    requestId: requestId(req),
    ...entry
  })
}

export default function register(router, {
  sendJson,
  readJsonBody,
  getAccidentById,
  updateAccident,
  audit,
  goldCaseQueuePath,
  goldCaseLabelsPath,
  reviewArchiveStore
}) {
  const reviewOptions = {
    ...(goldCaseQueuePath ? { queuePath: goldCaseQueuePath } : {}),
    ...(goldCaseLabelsPath ? { labelsPath: goldCaseLabelsPath } : {})
  }

  router.get('/api/gold-cases', (req, res) => {
    sendJson(res, 200, loadGoldCaseReview(reviewOptions))
  })

  router.get('/api/gold-cases/:id', (req, res, url, params) => {
    const id = sanitizeRecordId(params.id)
    if (!id) {
      sendJson(res, 400, { message: '事故 ID 无效。' })
      return
    }
    const item = getGoldCaseReviewItem(id, reviewOptions)
    if (!item) {
      sendJson(res, 404, { message: '未找到对应的金标案例。' })
      return
    }
    sendJson(res, 200, { item })
  })

  router.post('/api/gold-cases/:id/apply', async (req, res, url, params) => {
    const id = sanitizeRecordId(params.id)
    if (!id) {
      sendJson(res, 400, { message: '事故 ID 无效。' })
      return
    }
    try {
      const body = await readJsonBody(req)
      const result = applyGoldCaseLabels({
        id,
        confirm: body?.confirm,
        reviewer: body?.reviewer,
        getAccidentById,
        updateAccident,
        ...reviewOptions
      })
      if (reviewArchiveStore) {
        try {
          const labelsPath = goldCaseLabelsPath || resolveGoldCaseLabelsPath()
          if (existsSync(labelsPath)) reviewArchiveStore.importGoldLabels(JSON.parse(readFileSync(labelsPath, 'utf8')))
        } catch (archiveError) {
          writeAudit(audit, req, {
            action: 'gold-case.archive',
            targetType: 'accident',
            targetId: id,
            outcome: 'failure',
            details: { message: archiveError.message || '金标归档同步失败。' }
          })
        }
      }
      writeAudit(audit, req, {
        action: 'gold-case.apply',
        targetType: 'accident',
        targetId: id,
        outcome: 'success',
        details: { appliedFields: result.appliedFields, reviewer: body?.reviewer || '' }
      })
      sendJson(res, 200, result)
    } catch (error) {
      writeAudit(audit, req, {
        action: 'gold-case.apply',
        targetType: 'accident',
        targetId: id,
        outcome: 'failure',
        details: { message: error.message || '金标草稿回写失败。' }
      })
      sendJson(res, 400, { message: error.message || '金标草稿回写失败。' })
    }
  })
}
