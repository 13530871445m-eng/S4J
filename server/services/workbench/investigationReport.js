import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const FONT = { ascii: 'Arial', hAnsi: 'Arial', eastAsia: 'Microsoft YaHei' }
const REPORT_DIR = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_PDF_FONT = path.resolve(REPORT_DIR, '../../assets/fonts/NotoSansSC-Regular.otf')

let docxModulePromise = null
let pdfkitModulePromise = null

function loadDocx() {
  if (!docxModulePromise) {
    docxModulePromise = import('docx').catch((error) => {
      docxModulePromise = null
      throw error
    })
  }
  return docxModulePromise
}

async function loadPdfDocument() {
  if (!pdfkitModulePromise) {
    pdfkitModulePromise = import('pdfkit').catch((error) => {
      pdfkitModulePromise = null
      throw error
    })
  }
  const mod = await pdfkitModulePromise
  return mod.default || mod
}

function text(value, maxLength = 1600) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return ''
  return String(value).slice(0, maxLength)
}

function display(value) {
  return text(value) || '未记录'
}

export function resolveInvestigationPdfFontPath(explicitPath = process.env.S4J_PDF_FONT_PATH) {
  const candidate = String(explicitPath || '').trim() || DEFAULT_PDF_FONT
  return path.resolve(candidate)
}

export function buildInvestigationReportModel({
  accident,
  measures = [],
  fiveWhy = { steps: [] },
  sessions = [],
  bundle = null
} = {}) {
  if (!accident) throw new Error('缺少事故记录，无法生成调查报告。')

  const sections = [
    {
      heading: '一、事故经过',
      paragraphs: [
        `发生时间：${display(accident['时间'] || accident.occurredAt)}`,
        `涉事单位：${display(accident['涉事单位'])}；省份：${display(accident['省份'])}`,
        `事故类型：${display(accident['事故类型'])}；事故等级：${display(accident['事故等级'])}`,
        `工艺设备：${display(accident['工艺设备'])}；化工工艺：${display(accident['化工工艺'])}`,
        `伤亡：死亡 ${text(accident['死亡人数'] || 0)} 人，受伤 ${text(accident['受伤人数'] || 0)} 人；经济损失：${display(accident['经济损失'])}`
      ]
    }
  ]

  const causeParagraphs = [
    `直接原因：${display(accident['直接原因'])}`,
    `间接原因：${display(accident['间接原因'])}`,
    `AcciMap 编码：${Array.isArray(accident.accimapCauses) && accident.accimapCauses.length ? accident.accimapCauses.join('、') : '尚未标注'}`
  ]
  if (bundle?.trace?.accimapLayers?.length) {
    for (const layer of bundle.trace.accimapLayers.slice(0, 6)) {
      const labels = (layer.nodes || []).map((node) => text(node.label || node.name)).filter(Boolean)
      causeParagraphs.push(`${text(layer.levelLabel)}：${labels.join('、') || '本层暂无节点'}`)
    }
  }
  const whySteps = Array.isArray(fiveWhy?.steps) ? fiveWhy.steps : []
  if (whySteps.length) {
    causeParagraphs.push('5-Why 追问：')
    for (const step of whySteps) {
      causeParagraphs.push(`${text(step.order)}. ${text(step.question)} ${text(step.answer)}`)
    }
  } else {
    causeParagraphs.push('5-Why 追问：尚未填写。')
  }
  sections.push({ heading: '二、原因分析', paragraphs: causeParagraphs })

  sections.push({
    heading: '三、性质认定',
    paragraphs: [
      `按现有档案，事故等级记为“${display(accident['事故等级'])}”。该认定依据国务院令第493号第三条的死亡人数口径，仍需对照正式调查结论。`
    ]
  })

  sections.push({
    heading: '四、责任划分',
    paragraphs: [
      `车间级责任人：${display(accident['车间级责任人'])}`,
      `班组级责任人：${display(accident['班组级责任人'])}`,
      '责任划分仅复述档案字段，不构成行政或司法结论。'
    ]
  })

  const suggestionParagraphs = sessions.length
    ? sessions.slice(0, 8).map((session) => `${display(session.method)}：${text(session.conclusion) || text(session.hypothesis) || '已记录分析会话'}`)
    : ['尚未保存分析会话。建议先完成原因复核，再形成处理意见。']
  sections.push({ heading: '五、处理建议', paragraphs: suggestionParagraphs })

  const measureParagraphs = [
    ['工程技术措施', accident['工程技术措施']],
    ['管理措施', accident['管理措施']],
    ['培训教育措施', accident['培训教育措施']],
    ['个体防护措施', accident['个体防护措施']],
    ['应急处置措施', accident['应急处置措施']]
  ].map(([label, value]) => `${label}：${text(value) || '档案未填写'}`)
  if (measures.length) {
    measureParagraphs.push('整改跟踪：')
    for (const measure of measures.slice(0, 20)) {
      measureParagraphs.push(`${display(measure.measureType)} / ${display(measure.status)}：${display(measure.content)}；责任人：${text(measure.responsible) || '未指定'}；验证方式：${text(measure.verifyMethod) || '未填写'}`)
    }
  } else {
    measureParagraphs.push('整改跟踪：尚未建立措施条目。')
  }
  sections.push({ heading: '六、防范措施', paragraphs: measureParagraphs })

  sections.push({
    heading: '适用限制',
    paragraphs: [
      '监测数据若来自仿真，不得写成现场观测。启发式或降级分析结果需单独标注。本报告不能替代法定事故调查文书。',
      `生成时间：${new Date().toISOString()}`
    ]
  })

  return {
    title: 'S4J 事故调查分析报告',
    accidentId: text(accident.id),
    accidentName: display(accident['事故名称'] || accident.accidentName),
    intro: '本报告按事故经过、原因分析、性质认定、责任划分、处理建议、防范措施六段组织。结论来自本机档案与已保存的分析记录，需专业人员复核。',
    sections
  }
}

export async function createInvestigationReportDocx(input = {}) {
  const model = buildInvestigationReportModel(input)
  const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await loadDocx()
  const run = (value, options = {}) => new TextRun({ text: text(value) || '未记录', font: FONT, size: 22, ...options })
  const paragraph = (value) => new Paragraph({ children: [run(value)], spacing: { after: 100 } })
  const heading = (value) => new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 220, after: 120 },
    children: [run(value, { bold: true, size: 28 })]
  })
  const children = [
    new Paragraph({
      alignment: 'center',
      spacing: { before: 300, after: 220 },
      children: [run(model.title, { bold: true, size: 40 })]
    }),
    paragraph(`事故编号：${model.accidentId}`),
    paragraph(`事故名称：${model.accidentName}`),
    paragraph(model.intro)
  ]

  for (const section of model.sections) {
    children.push(heading(section.heading))
    for (const line of section.paragraphs) children.push(paragraph(line))
  }

  const document = new Document({
    styles: { default: { document: { run: { font: FONT, size: 22 } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 } } },
      children
    }]
  })
  return Packer.toBuffer(document)
}

export async function createInvestigationReportPdf(input = {}) {
  const model = buildInvestigationReportModel(input)
  const fontPath = resolveInvestigationPdfFontPath(input.fontPath)
  if (!existsSync(fontPath)) {
    throw new Error(`调查报告 PDF 缺少中文字体：${fontPath}`)
  }

  const PDFDocument = await loadPdfDocument()
  const doc = new PDFDocument({
    size: 'A4',
    margin: 56,
    info: {
      Title: `${model.title} ${model.accidentId}`,
      Author: 'S4J',
      Subject: '事故调查分析报告'
    }
  })

  const chunks = []
  const bufferPromise = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })

  doc.font(fontPath)
  doc.fontSize(18).text(model.title, { align: 'center' })
  doc.moveDown(0.8)
  doc.fontSize(11)
  doc.text(`事故编号：${model.accidentId}`)
  doc.text(`事故名称：${model.accidentName}`)
  doc.moveDown(0.4)
  doc.text(model.intro, { align: 'left' })

  for (const section of model.sections) {
    doc.moveDown(0.8)
    doc.fontSize(14).text(section.heading)
    doc.moveDown(0.3)
    doc.fontSize(11)
    for (const line of section.paragraphs) {
      doc.text(line, { align: 'left' })
      doc.moveDown(0.2)
    }
  }

  doc.end()
  return bufferPromise
}

export async function createInvestigationReport(input = {}, format = 'docx') {
  const normalized = String(format || 'docx').trim().toLowerCase()
  if (normalized === 'pdf') return createInvestigationReportPdf(input)
  if (normalized === 'docx') return createInvestigationReportDocx(input)
  throw new Error('调查报告仅支持 docx 或 pdf。')
}
