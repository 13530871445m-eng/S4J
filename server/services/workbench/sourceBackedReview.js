import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assertSourceBackedApplyAllowed,
  mergeSourceBackedReview
} from '../../../shared/services/sourceBackedReview.js'

const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

export function resolveSourceBackedDraftsPath() {
  return process.env.S4J_SOURCE_BACKED_DRAFTS_PATH
    ? path.resolve(process.env.S4J_SOURCE_BACKED_DRAFTS_PATH)
    : path.join(SERVER_DIR, 'workspace', 'source-backed-drafts.json')
}

function readJsonIfExists(filePath) {
  if (!existsSync(filePath)) return null
  return JSON.parse(readFileSync(filePath, 'utf8'))
}

export function loadSourceBackedReview({
  draftsPath = resolveSourceBackedDraftsPath()
} = {}) {
  const draftsDoc = readJsonIfExists(draftsPath)
  if (!draftsDoc) {
    return {
      available: false,
      message: '尚未生成本机原文补档草稿。',
      counts: { total: 0, draft: 0, draftPartial: 0, blocked: 0, appliedRuntime: 0, unlabeled: 0 },
      items: []
    }
  }
  return {
    available: true,
    draftsPath,
    ...mergeSourceBackedReview({ draftsDoc })
  }
}

export function getSourceBackedReviewItem(id, options = {}) {
  const review = loadSourceBackedReview(options)
  return review.items.find((item) => String(item.id) === String(id)) || null
}

export function applySourceBackedLabels({
  id,
  confirm,
  reviewer,
  getAccidentById,
  updateAccident,
  draftsPath = resolveSourceBackedDraftsPath()
} = {}) {
  const accident = typeof getAccidentById === 'function' ? getAccidentById(id) : null
  const reviewItem = getSourceBackedReviewItem(id, { draftsPath })
  const patch = assertSourceBackedApplyAllowed({ confirm, reviewer, accident, reviewItem })
  if (typeof updateAccident !== 'function') {
    throw new Error('事故更新服务不可用。')
  }
  const item = updateAccident(id, patch)
  if (!item) throw new Error('未找到对应的事故记录。')

  const draftsDoc = readJsonIfExists(draftsPath)
  if (draftsDoc && Array.isArray(draftsDoc.items)) {
    const reviewedAt = new Date().toISOString()
    draftsDoc.items = draftsDoc.items.map((entry) => {
      if (String(entry.id) !== String(id)) return entry
      return {
        ...entry,
        status: 'applied-runtime',
        labels: {
          ...(entry.labels || {}),
          reviewer: String(reviewer).trim(),
          reviewedAt
        }
      }
    })
    writeFileSync(draftsPath, `${JSON.stringify(draftsDoc, null, 2)}\n`, 'utf8')
  }

  return {
    item,
    appliedFields: Object.keys(patch),
    nextStep: '原文补档回写只更新运行库。确认无误后再显式回写正式快照，不要自动执行 data:sync。'
  }
}
