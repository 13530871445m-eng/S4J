import { isHeuristicBackfillRecord } from './heuristicBackfill.js'

export const GOLD_CASE_APPLY_CONFIRM = 'APPLY_GOLD_CASE_LABELS'

export const GOLD_CASE_APPLY_FIELDS = Object.freeze([
  '事故类型',
  '直接原因',
  '间接原因',
  '所在车间',
  '所在班组',
  '车间级责任人',
  '班组级责任人',
  'accimapCauses'
])

export const GOLD_CASE_SUGGESTION_FIELDS = Object.freeze([
  '工程技术措施',
  '管理措施',
  '培训教育措施',
  '个体防护措施',
  '应急处置措施'
])

const SKIP_EMPTY_KEYS = new Set(['reviewer', 'reviewedAt', 'sourceExcerpt', 'notes', 'measures'])

function text(value) {
  return String(value ?? '').trim()
}

export function emptyGoldCaseLabels() {
  return {
    accimapCauses: [],
    直接原因: '',
    间接原因: '',
    所在车间: '',
    所在班组: '',
    事故发生可能性L: null,
    暴露频率E: null,
    后果严重性C: null,
    工程技术措施: '',
    管理措施: '',
    培训教育措施: '',
    个体防护措施: '',
    应急处置措施: '',
    车间级责任人: '',
    班组级责任人: '',
    事故类型: '',
    measures: [],
    reviewer: '',
    reviewedAt: '',
    sourceExcerpt: '',
    notes: ''
  }
}

export function listEmptyGoldCaseFields(labels = {}) {
  const empty = []
  for (const [key, value] of Object.entries(labels || {})) {
    if (SKIP_EMPTY_KEYS.has(key)) continue
    if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) empty.push(key)
  }
  return empty
}

export function pickGoldCaseApplyPatch(labels = {}) {
  const patch = {}
  for (const field of GOLD_CASE_APPLY_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(labels, field)) continue
    const value = labels[field]
    if (field === 'accimapCauses') {
      const causes = Array.isArray(value)
        ? value.map((item) => Number(item)).filter((item) => Number.isInteger(item) && item >= 1 && item <= 30)
        : []
      if (causes.length) patch.accimapCauses = causes
      continue
    }
    if (text(value)) patch[field] = text(value)
  }
  return patch
}

export function mergeGoldCaseReview({ queue = {}, labelsDoc = {} } = {}) {
  const queueItems = Array.isArray(queue.items) ? queue.items : []
  const labelItems = Array.isArray(labelsDoc.items) ? labelsDoc.items : []
  const labelsById = new Map(labelItems.map((item) => [String(item.id), item]))
  const items = queueItems.map((queueItem) => {
    const draft = labelsById.get(String(queueItem.id)) || null
    const labels = { ...emptyGoldCaseLabels(), ...(draft?.labels || {}) }
    return {
      id: String(queueItem.id),
      accidentName: text(queueItem.accidentName),
      accidentType: text(queueItem.accidentType),
      sourceUrl: text(queueItem.sourceUrl),
      sourceKind: text(draft?.sourceKind || queueItem.sourceKind),
      currentArchive: queueItem.currentArchive || {},
      status: draft?.status || 'unlabeled',
      confidence: draft?.confidence || '',
      sourceUsed: text(draft?.sourceUsed),
      blockedReason: text(draft?.blockedReason),
      citations: Array.isArray(draft?.citations) ? draft.citations : [],
      labels,
      emptyFields: listEmptyGoldCaseFields(labels),
      applyPatch: pickGoldCaseApplyPatch(labels),
      suggestionFields: GOLD_CASE_SUGGESTION_FIELDS.filter((field) => String(labels[field] || '').trim())
    }
  })
  return {
    generatedAt: labelsDoc.generatedAt || queue.generatedAt || '',
    status: labelsDoc.status || queue.labelingStatus || 'unlabeled',
    instruction: labelsDoc.instruction || queue.instruction || '',
    counts: {
      total: items.length,
      draft: items.filter((item) => item.status === 'draft').length,
      draftPartial: items.filter((item) => item.status === 'draft-partial').length,
      blocked: items.filter((item) => item.status === 'blocked').length,
      unlabeled: items.filter((item) => item.status === 'unlabeled').length,
      appliedRuntime: items.filter((item) => item.status === 'applied-runtime').length
    },
    items
  }
}

export function assertGoldCaseApplyAllowed({
  confirm,
  reviewer,
  accident,
  reviewItem
} = {}) {
  if (text(confirm) !== GOLD_CASE_APPLY_CONFIRM) {
    throw new Error(`回写金标草稿需要显式确认 ${GOLD_CASE_APPLY_CONFIRM}。`)
  }
  if (!text(reviewer)) {
    throw new Error('回写金标草稿必须填写复核人。')
  }
  if (!accident) {
    throw new Error('未找到对应的事故记录。')
  }
  if (isHeuristicBackfillRecord(accident)) {
    throw new Error('启发式回填记录不能作为金标回写对象。')
  }
  if (!reviewItem) {
    throw new Error('未找到对应的金标草稿。')
  }
  if (reviewItem.status === 'blocked' || reviewItem.status === 'unlabeled') {
    throw new Error(reviewItem.blockedReason || '该条尚未形成可回写的原文草稿。')
  }
  if (isHeuristicBackfillRecord({ _backfillSource: reviewItem.sourceUsed })) {
    throw new Error('启发式回填来源不能作为金标依据。')
  }
  const patch = pickGoldCaseApplyPatch(reviewItem.labels)
  if (!Object.keys(patch).length) {
    throw new Error('草稿没有可回写的原文依据字段。')
  }
  return patch
}
