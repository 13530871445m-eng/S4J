import { ScenarioInputError } from './evidence.js'

let docxModulePromise = null
function loadDocx() {
  if (!docxModulePromise) {
    docxModulePromise = import('docx').catch((error) => {
      docxModulePromise = null
      throw error
    })
  }
  return docxModulePromise
}

const MAX_STRING_LENGTH = 500
const MAX_CANDIDATE_CHAINS = 3
const MAX_LAYERS = 6
const MAX_NODES_PER_LAYER = 30
const MAX_CASE_IDS = 30
const EMPTY_RESULT_TEXT = '本次快照未包含该项分析结果。'
const REPORT_FONT = { ascii: 'Arial', hAnsi: 'Arial', eastAsia: 'Microsoft YaHei' }

function text(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return ''
  return String(value).slice(0, MAX_STRING_LENGTH)
}

function textList(value, limit = MAX_CASE_IDS) {
  return (Array.isArray(value) ? value : []).slice(0, limit).map(text).filter(Boolean)
}

function plainObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function normalizeNode(node) {
  const source = plainObject(node)
  return {
    label: text(source.label),
    evidenceKind: text(source.evidenceKind),
    caseCoverageRate: text(source.confidence),
    caseIds: textList(source.caseIds || source?.basis?.caseIds)
  }
}

function normalizeChain(chain, index) {
  const source = plainObject(chain)
  return {
    rank: text(source.rank || index + 1),
    caseMatchRate: text(source.confidence),
    layers: (Array.isArray(source.layers) ? source.layers : []).slice(0, MAX_LAYERS).map((layer) => {
      const layerSource = plainObject(layer)
      return {
        levelName: text(layerSource.levelLabel || layerSource.levelName || layerSource.levelId),
        nodes: (Array.isArray(layerSource.nodes) ? layerSource.nodes : []).slice(0, MAX_NODES_PER_LAYER).map(normalizeNode)
      }
    })
  }
}

function normalizeResult(result) {
  const source = plainObject(result)
  return {
    normalizedInput: plainObject(source.normalizedInput),
    question: plainObject(source.question),
    status: text(source.status),
    candidateChains: (Array.isArray(source.candidateChains) ? source.candidateChains : [])
      .slice(0, MAX_CANDIDATE_CHAINS)
      .map(normalizeChain),
    meta: plainObject(source.meta)
  }
}

function normalizeBarrier(barrier) {
  const source = plainObject(barrier)
  const coverage = source.coverage
  return {
    healthScore: text(source.healthScore),
    dataCompleteness: text(source.confidence),
    coverage: typeof coverage === 'object' && coverage !== null
      ? Object.entries(coverage).slice(0, 10).map(([key, value]) => `${text(key)}=${text(value)}`).filter(Boolean).join('；')
      : text(coverage),
    weakBarriers: (Array.isArray(source.weakBarriers) ? source.weakBarriers : []).slice(0, MAX_CASE_IDS)
      .map((item) => text(typeof item === 'object' ? item?.name || item?.label || item?.barrierId : item)).filter(Boolean),
    protectionGaps: (Array.isArray(source.protectionGaps) ? source.protectionGaps : []).slice(0, MAX_CASE_IDS)
      .map((item) => text(typeof item === 'object' ? item?.label || item?.causeLabel || item?.barrierId || item?.causeNum : item)).filter(Boolean)
  }
}

export function validateScenarioReportModel(model) {
  const source = plainObject(model)
  if (!source.trace && !source.warning && !source.barrier) throw new ScenarioInputError('invalid_report_model')

  return {
    generatedAt: text(source.generatedAt),
    trace: source.trace ? normalizeResult(source.trace) : null,
    warning: source.warning ? normalizeResult(source.warning) : null,
    barrier: source.barrier ? normalizeBarrier(source.barrier) : null
  }
}

function observedTypes(result) {
  const input = plainObject(result?.normalizedInput)
  const meta = plainObject(result?.meta)
  return textList(input.observedAccidentTypes || meta.observedAccidentTypes)
}

function createDocxBuilders({ HeadingLevel, Paragraph, TextRun }) {
  const run = (value, options = {}) => new TextRun({ text: text(value), font: REPORT_FONT, size: 22, ...options })
  const paragraph = (value, options = {}) => new Paragraph({ children: [run(value, options)], spacing: { after: 100 } })
  const heading = (value, level = HeadingLevel.HEADING_1) => new Paragraph({
    heading: level,
    spacing: { before: 220, after: 120 },
    children: [run(value, { bold: true, size: level === HeadingLevel.HEADING_1 ? 30 : 25, color: '1A3A5C' })]
  })
  return { run, paragraph, heading }
}

function appendInput(children, trace, warning, { paragraph }) {
  const types = [...new Set([...observedTypes(trace), ...observedTypes(warning)])]
  if (types.length === 0) {
    children.push(paragraph(EMPTY_RESULT_TEXT))
    return
  }
  children.push(paragraph(`观测事故类型：${types.join('、')}`))
}

function appendQuestionAndAnswer(children, trace, { paragraph }) {
  const question = plainObject(trace?.question)
  const answers = Array.isArray(trace?.normalizedInput?.answers) ? trace.normalizedInput.answers : []
  if (!question.text && !question.label && !question.question && answers.length === 0) {
    children.push(paragraph(EMPTY_RESULT_TEXT))
    return
  }
  if (question.text || question.label || question.question) children.push(paragraph(`当前问题：${text(question.text || question.label || question.question)}`))
  for (const answer of answers.slice(0, MAX_CASE_IDS)) {
    const source = plainObject(answer)
    children.push(paragraph(`回答：${text(source.questionId || source.question || '问题')} = ${text(source.answer)}`))
  }
}

function appendChains(children, trace, warning, { paragraph }) {
  const chains = [...(trace?.candidateChains || []), ...(warning?.candidateChains || [])].slice(0, MAX_CANDIDATE_CHAINS)
  const warningStatus = text(warning?.status)
  if (warningStatus) children.push(paragraph(`预警状态：${warningStatus}`))
  if (chains.length === 0) {
    children.push(paragraph(EMPTY_RESULT_TEXT))
    return
  }
  for (const chain of chains) {
    children.push(paragraph(`候选链 ${chain.rank || '—'}，案例匹配度：${chain.caseMatchRate || '—'}`, { bold: true }))
    for (const layer of chain.layers) {
      children.push(paragraph(`层级：${layer.levelName || '未命名层级'}`))
      for (const node of layer.nodes) {
        const details = [node.label || '未命名节点', node.evidenceKind && `证据类型：${node.evidenceKind}`, node.caseIds.length > 0 && `案例：${node.caseIds.join('、')}`]
          .filter(Boolean).join('；')
        children.push(paragraph(details))
      }
    }
  }
}

function appendEvidence(children, trace, warning, { paragraph }) {
  const chains = [...(trace?.candidateChains || []), ...(warning?.candidateChains || [])].slice(0, MAX_CANDIDATE_CHAINS)
  const evidence = chains.flatMap((chain) => chain.layers.flatMap((layer) => layer.nodes))
  if (evidence.length === 0) {
    children.push(paragraph(EMPTY_RESULT_TEXT))
    return
  }
  for (const node of evidence) {
    children.push(paragraph(`节点：${node.label || '未命名节点'}；证据类型：${node.evidenceKind || '未说明'}；案例覆盖率：${node.caseCoverageRate || '—'}；案例编号：${node.caseIds.join('、') || '未列出'}`))
  }
}

function appendBarrier(children, barrier, { paragraph }) {
  if (!barrier) {
    children.push(paragraph(EMPTY_RESULT_TEXT))
    return
  }
  children.push(paragraph(`健康度：${barrier.healthScore || '—'}；数据完整度：${barrier.dataCompleteness || '—'}；覆盖情况：${barrier.coverage || '—'}`))
  children.push(paragraph(`薄弱屏障：${barrier.weakBarriers.join('、') || '未识别'}`))
  children.push(paragraph(`防护缺口：${barrier.protectionGaps.join('、') || '未识别'}`))
}

export async function createScenarioReportDocx(model) {
  const snapshot = validateScenarioReportModel(model)
  const docx = await loadDocx()
  const { Document, Packer, Paragraph } = docx
  const builders = createDocxBuilders(docx)
  const { run, paragraph, heading } = builders
  const children = [
    new Paragraph({ alignment: 'center', spacing: { before: 360, after: 220 }, children: [run('安全场景分析报告', { bold: true, size: 40, color: '1A3A5C' })] }),
    ...(snapshot.generatedAt ? [paragraph(`生成时间：${snapshot.generatedAt}`)] : []),
    heading('分析输入'),
  ]

  appendInput(children, snapshot.trace, snapshot.warning, builders)
  children.push(heading('问题与回答'))
  appendQuestionAndAnswer(children, snapshot.trace, builders)
  children.push(heading('候选事故链'))
  appendChains(children, snapshot.trace, snapshot.warning, builders)
  children.push(heading('案例证据与可追溯依据'))
  appendEvidence(children, snapshot.trace, snapshot.warning, builders)
  children.push(heading('安全屏障评估'))
  appendBarrier(children, snapshot.barrier, builders)

  const document = new Document({
    styles: {
      default: { document: { run: { font: REPORT_FONT, size: 22 } } }
    },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 } } },
      children
    }]
  })
  return Packer.toBuffer(document)
}
