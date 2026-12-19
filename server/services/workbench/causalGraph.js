import { WORKBENCH_ALGORITHM_VERSION } from './overview.js'
import { sanitizeWorkbenchText } from './overview.js'

const ADVICE_PATTERN = /建议|整改|应当|应该|立即|措施|加强|完善|防止|避免|必须|需进一步|及时组织/

function text(value) {
  return sanitizeWorkbenchText(value).trim()
}

function facts(value, limit = 8) {
  return text(value)
    .split(/[；;。\n]+/)
    .map((item) => item.replace(/^\s*\d+[.、)]\s*/, '').trim())
    .filter((item) => item.length >= 2 && !ADVICE_PATTERN.test(item))
    .slice(0, limit)
}

function evidenceNode({ id, label, type, accidentId, sourceField, evidenceRefs, algorithmVersion }) {
  return {
    id,
    label,
    type,
    evidenceKind: 'case-field',
    caseIds: accidentId ? [String(accidentId)] : [],
    sourceField,
    evidenceRefs: evidenceRefs?.length
      ? evidenceRefs
      : [`case:${accidentId || 'unknown'}:${sourceField}`],
    validationStatus: 'research',
    algorithmVersion
  }
}

export function buildCausalGraph(accident = {}, options = {}) {
  const algorithmVersion = options.algorithmVersion || WORKBENCH_ALGORITHM_VERSION
  const accidentId = text(accident?.id)
  const nodes = []
  const edges = []
  const eventId = `event:${accidentId || 'selected'}`
  const eventLabel = text(accident?.事故类型) || text(accident?.事故名称) || '事故事件'
  nodes.push(evidenceNode({
    id: eventId,
    label: eventLabel,
    type: 'event',
    accidentId,
    sourceField: text(accident?.事故类型) ? '事故类型' : '事故名称',
    algorithmVersion
  }))

  const equipment = text(accident?.工艺设备)
  if (equipment) {
    nodes.push(evidenceNode({
      id: `condition:equipment:${accidentId}`,
      label: equipment,
      type: 'condition',
      accidentId,
      sourceField: '工艺设备',
      algorithmVersion
    }))
  }

  const indirect = facts(accident?.间接原因, 7)
  const direct = facts(accident?.直接原因, 8)
  indirect.forEach((label, index) => nodes.push(evidenceNode({
    id: `condition:${accidentId}:${index + 1}`,
    label,
    type: 'condition',
    accidentId,
    sourceField: '间接原因',
    algorithmVersion
  })))
  direct.forEach((label, index) => nodes.push(evidenceNode({
    id: `direct:${accidentId}:${index + 1}`,
    label,
    type: 'direct-cause',
    accidentId,
    sourceField: '直接原因',
    algorithmVersion
  })))

  const consequenceParts = []
  if (Number(accident?.死亡人数) > 0) consequenceParts.push(`死亡 ${Number(accident.死亡人数)} 人`)
  if (Number(accident?.受伤人数) > 0) consequenceParts.push(`受伤 ${Number(accident.受伤人数)} 人`)
  if (text(accident?.经济损失)) consequenceParts.push(`经济损失 ${text(accident.经济损失)}`)
  if (consequenceParts.length > 0) {
    const consequenceFields = []
    if (Number(accident?.死亡人数) > 0) consequenceFields.push('死亡人数')
    if (Number(accident?.受伤人数) > 0) consequenceFields.push('受伤人数')
    if (text(accident?.经济损失)) consequenceFields.push('经济损失')
    nodes.push(evidenceNode({
      id: `consequence:${accidentId}`,
      label: consequenceParts.join('，'),
      type: 'consequence',
      accidentId,
      sourceField: '死亡人数/受伤人数/经济损失',
      evidenceRefs: consequenceFields.map((field) => `case:${accidentId || 'unknown'}:${field}`),
      algorithmVersion
    }))
    edges.push({ id: `edge:event:consequence:${accidentId}`, from: eventId, to: `consequence:${accidentId}`, label: '导致' })
  }

  const directIds = direct.map((_, index) => `direct:${accidentId}:${index + 1}`)
  directIds.forEach((directId, index) => {
    edges.push({ id: `edge:direct:event:${index}`, from: directId, to: eventId, label: '引发' })
  })
  if (equipment && directIds[0]) {
    edges.push({ id: `edge:equipment:direct:${accidentId}`, from: `condition:equipment:${accidentId}`, to: directIds[0], label: '涉及' })
  }
  indirect.forEach((_, index) => {
    const target = directIds[index % Math.max(1, directIds.length)] || eventId
    edges.push({ id: `edge:condition:${index}`, from: `condition:${accidentId}:${index + 1}`, to: target, label: '促成' })
  })

  const boundedEdges = edges
    .filter((edge) => nodes.some((node) => node.id === edge.from) && nodes.some((node) => node.id === edge.to))
  return {
    nodes: nodes.slice(0, 25),
    edges: boundedEdges.slice(0, 40),
    sourceNodeCount: nodes.length,
    sourceEdgeCount: boundedEdges.length
  }
}
