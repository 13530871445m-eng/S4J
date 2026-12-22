import { isHeuristicBackfillRecord } from './heuristicBackfill.js'
import { pickGoldCaseApplyPatch } from './goldCaseReview.js'

export const SOURCE_BACKED_APPLY_CONFIRM = 'APPLY_SOURCE_BACKED_LABELS'

function text(value) {
  return String(value ?? '').trim()
}

function isPreliminaryCause(value) {
  const cause = text(value)
  return !cause || /初步|正在调查|具体原因/.test(cause)
}

function isValidWorkshop(value) {
  const workshop = text(value)
  return /^[\u4e00-\u9fff0-9]{1,8}车间$/.test(workshop)
    && !/^(在|的|至|和|及|造成|导致)/.test(workshop)
    && !/公司|集团|人员|维修|组织|位于|泄漏|扩散|所在|相邻|整个|现场/.test(workshop)
}

export function pickSourceBackedApplyPatch(accident = {}, labels = {}) {
  const patch = pickGoldCaseApplyPatch(labels)
  const currentDirect = text(accident['直接原因'])
  if (
    patch['直接原因']
    && currentDirect
    && labels.replaceDirect !== true
    && !isPreliminaryCause(currentDirect)
    && currentDirect.length > text(patch['直接原因']).length + 20
  ) {
    delete patch['直接原因']
  }
  if (labels.clearType === true && text(accident['事故类型']) && !patch['事故类型']) {
    patch['事故类型'] = ''
  }
  if (text(accident['所在车间']) || (patch['所在车间'] && !isValidWorkshop(patch['所在车间']))) {
    delete patch['所在车间']
  }
  const currentIndirect = text(accident['间接原因'])
  if (labels.clearIndirect === true && currentIndirect) {
    patch['间接原因'] = ''
  } else if (currentIndirect && !labels.replaceIndirect) {
    delete patch['间接原因']
  }
  const currentCauses = Array.isArray(accident.accimapCauses)
    ? accident.accimapCauses.map((item) => Number(item)).filter((item) => Number.isInteger(item) && item >= 1 && item <= 30)
    : []
  const draftCauses = Array.isArray(patch.accimapCauses) ? patch.accimapCauses : []
  const nextCauses = labels.replaceCauses === true
    ? [...new Set(draftCauses)]
    : [...new Set([...currentCauses, ...draftCauses])]
  if (nextCauses.length) patch.accimapCauses = nextCauses
  else delete patch.accimapCauses
  return patch
}

export function mergeSourceBackedReview({ draftsDoc = {} } = {}) {
  const items = (Array.isArray(draftsDoc.items) ? draftsDoc.items : []).map((draft) => {
    const labels = draft.labels || {}
    return {
      id: String(draft.id),
      accidentName: text(draft.accidentName),
      sourceUrl: text(draft.originalSourceUrl),
      sourceUsed: text(draft.sourceUsed),
      sourceKind: text(draft.sourceKind),
      status: draft.status || 'unlabeled',
      confidence: draft.confidence || '',
      blockedReason: text(draft.blockedReason),
      citations: Array.isArray(draft.citations) ? draft.citations : [],
      labels,
      applyPatch: pickGoldCaseApplyPatch(labels),
      currentArchive: draft.currentArchive || {}
    }
  })
  return {
    generatedAt: draftsDoc.generatedAt || '',
    status: draftsDoc.status || 'unlabeled',
    instruction: draftsDoc.instruction || '',
    counts: {
      total: items.length,
      draft: items.filter((item) => item.status === 'draft').length,
      draftPartial: items.filter((item) => item.status === 'draft-partial').length,
      blocked: items.filter((item) => item.status === 'blocked').length,
      appliedRuntime: items.filter((item) => item.status === 'applied-runtime').length,
      unlabeled: items.filter((item) => item.status === 'unlabeled').length
    },
    items
  }
}

export function assertSourceBackedApplyAllowed({
  confirm,
  reviewer,
  accident,
  reviewItem
} = {}) {
  if (text(confirm) !== SOURCE_BACKED_APPLY_CONFIRM) {
    throw new Error(`回写原文补档草稿需要显式确认 ${SOURCE_BACKED_APPLY_CONFIRM}。`)
  }
  if (!text(reviewer)) {
    throw new Error('回写原文补档草稿必须填写复核人。')
  }
  if (!accident) {
    throw new Error('未找到对应的事故记录。')
  }
  if (isHeuristicBackfillRecord(accident)) {
    throw new Error('启发式回填记录不能作为原文补档回写对象。')
  }
  if (!reviewItem) {
    throw new Error('未找到对应的原文补档草稿。')
  }
  if (reviewItem.status === 'blocked' || reviewItem.status === 'unlabeled') {
    throw new Error(reviewItem.blockedReason || '该条尚未形成可回写的原文草稿。')
  }
  if (isHeuristicBackfillRecord({ _backfillSource: reviewItem.sourceUsed })) {
    throw new Error('启发式回填来源不能作为原文补档依据。')
  }
  const patch = pickSourceBackedApplyPatch(accident, reviewItem.labels)
  if (!Object.keys(patch).length) {
    throw new Error('草稿没有可回写的原文依据字段。')
  }
  return patch
}
