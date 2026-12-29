import { existsSync, readFileSync } from 'node:fs'
import { sanitizeRecordId } from '../security/dataPaths.js'
import {
  applySourceBackedLabels,
  getSourceBackedReviewItem,
  loadSourceBackedReview,
  resolveSourceBackedDraftsPath
} from '../services/workbench/sourceBackedReview.js'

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
  sourceBackedDraftsPath,
  reviewArchiveStore
}) {
  const reviewOptions = sourceBackedDraftsPath ? { draftsPath: sourceBackedDraftsPath } : {}

  router.get('/api/source-backed-drafts', (req, res) => {
    sendJson(res, 200, loadSourceBackedReview(reviewOptions))
  })

  router.get('/api/source-backed-drafts/:id', (req, res, url, params) => {
    const id = sanitizeRecordId(params.id)
    if (!id) {
      sendJson(res, 400, { message: '事故 ID 无效。' })
      return
    }
    const item = getSourceBackedReviewItem(id, reviewOptions)
    if (!item) {
      sendJson(res, 404, { message: '未找到对应的原文补档草稿。' })
      return
    }
    sendJson(res, 200, { item })
  })

  router.post('/api/source-backed-drafts/:id/apply', async (req, res, url, params) => {
    const id = sanitizeRecordId(params.id)
    if (!id) {
      sendJson(res, 400, { message: '事故 ID 无效。' })
      return
    }
    try {
      const body = await readJsonBody(req)
      const result = applySourceBackedLabels({
        id,
        confirm: body?.confirm,
        reviewer: body?.reviewer,
        getAccidentById,
        updateAccident,
        ...reviewOptions
      })
      if (reviewArchiveStore) {
        try {
          const draftsPath = sourceBackedDraftsPath || resolveSourceBackedDraftsPath()
          if (existsSync(draftsPath)) reviewArchiveStore.importSourceDrafts(JSON.parse(readFileSync(draftsPath, 'utf8')))
        } catch (archiveError) {
          writeAudit(audit, req, {
            action: 'source-backed.archive',
            targetType: 'accident',
            targetId: id,
            outcome: 'failure',
            details: { message: archiveError.message || '原文补档归档同步失败。' }
          })
        }
      }
      writeAudit(audit, req, {
        action: 'source-backed.apply',
        targetType: 'accident',
        targetId: id,
        outcome: 'success',
        details: { appliedFields: result.appliedFields, reviewer: body?.reviewer || '' }
      })
      sendJson(res, 200, result)
    } catch (error) {
      writeAudit(audit, req, {
        action: 'source-backed.apply',
        targetType: 'accident',
        targetId: id,
        outcome: 'failure',
        details: { message: error.message || '原文补档回写失败。' }
      })
      sendJson(res, 400, { message: error.message || '原文补档回写失败。' })
    }
  })
}
