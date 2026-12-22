import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assertGoldCaseApplyAllowed,
  mergeGoldCaseReview
} from '../../../shared/services/goldCaseReview.js'

const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

export function resolveGoldCaseQueuePath() {
  return process.env.S4J_GOLD_CASE_QUEUE_PATH
    ? path.resolve(process.env.S4J_GOLD_CASE_QUEUE_PATH)
    : path.join(SERVER_DIR, 'workspace', 'gold-case-queue.json')
}

export function resolveGoldCaseLabelsPath() {
  return process.env.S4J_GOLD_CASE_LABELS_PATH
    ? path.resolve(process.env.S4J_GOLD_CASE_LABELS_PATH)
    : path.join(SERVER_DIR, 'workspace', 'gold-case-labels.json')
}

function readJsonIfExists(filePath) {
  if (!existsSync(filePath)) return null
  return JSON.parse(readFileSync(filePath, 'utf8'))
}

export function loadGoldCaseReview({
  queuePath = resolveGoldCaseQueuePath(),
  labelsPath = resolveGoldCaseLabelsPath()
} = {}) {
  const queue = readJsonIfExists(queuePath)
  if (!queue) {
    return {
      available: false,
      message: '尚未生成金标案例队列。请先执行 npm.cmd run data:gold-queue。',
      counts: { total: 0, draft: 0, draftPartial: 0, blocked: 0, unlabeled: 0, appliedRuntime: 0 },
      items: []
    }
  }
  const labelsDoc = readJsonIfExists(labelsPath) || { items: [] }
  return {
    available: true,
    queuePath,
    labelsPath,
    ...mergeGoldCaseReview({ queue, labelsDoc })
  }
}

export function getGoldCaseReviewItem(id, options = {}) {
  const review = loadGoldCaseReview(options)
  return review.items.find((item) => String(item.id) === String(id)) || null
}

export function applyGoldCaseLabels({
  id,
  confirm,
  reviewer,
  getAccidentById,
  updateAccident,
  labelsPath = resolveGoldCaseLabelsPath(),
  queuePath = resolveGoldCaseQueuePath()
} = {}) {
  const accident = typeof getAccidentById === 'function' ? getAccidentById(id) : null
  const reviewItem = getGoldCaseReviewItem(id, { queuePath, labelsPath })
  const patch = assertGoldCaseApplyAllowed({ confirm, reviewer, accident, reviewItem })
  if (typeof updateAccident !== 'function') {
    throw new Error('事故更新服务不可用。')
  }
  const item = updateAccident(id, patch)
  if (!item) throw new Error('未找到对应的事故记录。')

  const labelsDoc = readJsonIfExists(labelsPath)
  if (labelsDoc && Array.isArray(labelsDoc.items)) {
    const reviewedAt = new Date().toISOString()
    labelsDoc.items = labelsDoc.items.map((entry) => {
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
    writeFileSync(labelsPath, `${JSON.stringify(labelsDoc, null, 2)}\n`, 'utf8')
  }

  return {
    item,
    appliedFields: Object.keys(patch),
    nextStep: '普通回写只更新运行库。确认无误后再显式回写正式快照，不要自动执行 data:sync。'
  }
}
