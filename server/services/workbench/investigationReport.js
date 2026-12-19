import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx'

const FONT = { ascii: 'Arial', hAnsi: 'Arial', eastAsia: 'Microsoft YaHei' }

function text(value, maxLength = 1600) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return ''
  return String(value).slice(0, maxLength)
}

function run(value, options = {}) {
  return new TextRun({ text: text(value) || '未记录', font: FONT, size: 22, ...options })
}

function paragraph(value) {
  return new Paragraph({ children: [run(value)], spacing: { after: 100 } })
}

function heading(value) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 220, after: 120 },
    children: [run(value, { bold: true, size: 28 })]
  })
}

export async function createInvestigationReportDocx({
  accident,
  measures = [],
  fiveWhy = { steps: [] },
  sessions = [],
  bundle = null
} = {}) {
  if (!accident) throw new Error('缺少事故记录，无法生成调查报告。')

  const children = [
    new Paragraph({
      alignment: 'center',
      spacing: { before: 300, after: 220 },
      children: [run('S4J 事故调查分析报告', { bold: true, size: 40 })]
    }),
    paragraph(`事故编号：${text(accident.id)}`),
    paragraph(`事故名称：${text(accident['事故名称'] || accident.accidentName)}`),
    paragraph('本报告按事故经过、原因分析、性质认定、责任划分、处理建议、防范措施六段组织。结论来自本机档案与已保存的分析记录，需专业人员复核。'),
    heading('一、事故经过'),
    paragraph(`发生时间：${text(accident['时间'] || accident.occurredAt)}`),
    paragraph(`涉事单位：${text(accident['涉事单位'])}；省份：${text(accident['省份'])}`),
    paragraph(`事故类型：${text(accident['事故类型'])}；事故等级：${text(accident['事故等级'])}`),
    paragraph(`工艺设备：${text(accident['工艺设备'])}；化工工艺：${text(accident['化工工艺'])}`),
    paragraph(`伤亡：死亡 ${text(accident['死亡人数'] || 0)} 人，受伤 ${text(accident['受伤人数'] || 0)} 人；经济损失：${text(accident['经济损失']) || '未记录'}`),
    heading('二、原因分析'),
    paragraph(`直接原因：${text(accident['直接原因'])}`),
    paragraph(`间接原因：${text(accident['间接原因'])}`),
    paragraph(`AcciMap 编码：${Array.isArray(accident.accimapCauses) && accident.accimapCauses.length ? accident.accimapCauses.join('、') : '尚未标注'}`)
  ]

  if (bundle?.trace?.accimapLayers?.length) {
    for (const layer of bundle.trace.accimapLayers.slice(0, 6)) {
      const labels = (layer.nodes || []).map((node) => text(node.label || node.name)).filter(Boolean)
      children.push(paragraph(`${text(layer.levelLabel)}：${labels.join('、') || '本层暂无节点'}`))
    }
  }

  const whySteps = Array.isArray(fiveWhy?.steps) ? fiveWhy.steps : []
  if (whySteps.length) {
    children.push(paragraph('5-Why 追问：'))
    for (const step of whySteps) {
      children.push(paragraph(`${text(step.order)}. ${text(step.question)} ${text(step.answer)}`))
    }
  } else {
    children.push(paragraph('5-Why 追问：尚未填写。'))
  }

  children.push(heading('三、性质认定'))
  children.push(paragraph(`按现有档案，事故等级记为“${text(accident['事故等级']) || '未记录'}”。该认定依据国务院令第493号第三条的死亡人数口径，仍需对照正式调查结论。`))

  children.push(heading('四、责任划分'))
  children.push(paragraph(`车间级责任人：${text(accident['车间级责任人']) || '未记录'}`))
  children.push(paragraph(`班组级责任人：${text(accident['班组级责任人']) || '未记录'}`))
  children.push(paragraph('责任划分仅复述档案字段，不构成行政或司法结论。'))

  children.push(heading('五、处理建议'))
  if (sessions.length) {
    for (const session of sessions.slice(0, 8)) {
      children.push(paragraph(`${text(session.method)}：${text(session.conclusion) || text(session.hypothesis) || '已记录分析会话'}`))
    }
  } else {
    children.push(paragraph('尚未保存分析会话。建议先完成原因复核，再形成处理意见。'))
  }

  children.push(heading('六、防范措施'))
  const fieldMeasures = [
    ['工程技术措施', accident['工程技术措施']],
    ['管理措施', accident['管理措施']],
    ['培训教育措施', accident['培训教育措施']],
    ['个体防护措施', accident['个体防护措施']],
    ['应急处置措施', accident['应急处置措施']]
  ]
  for (const [label, value] of fieldMeasures) {
    children.push(paragraph(`${label}：${text(value) || '档案未填写'}`))
  }
  if (measures.length) {
    children.push(paragraph('整改跟踪：'))
    for (const measure of measures.slice(0, 20)) {
      children.push(paragraph(`${text(measure.measureType)} / ${text(measure.status)}：${text(measure.content)}；责任人：${text(measure.responsible) || '未指定'}；验证方式：${text(measure.verifyMethod) || '未填写'}`))
    }
  } else {
    children.push(paragraph('整改跟踪：尚未建立措施条目。'))
  }

  children.push(heading('适用限制'))
  children.push(paragraph('监测数据若来自仿真，不得写成现场观测。启发式或降级分析结果需单独标注。本报告不能替代法定事故调查文书。'))
  children.push(paragraph(`生成时间：${new Date().toISOString()}`))

  const document = new Document({
    styles: { default: { document: { run: { font: FONT, size: 22 } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 } } },
      children
    }]
  })
  return Packer.toBuffer(document)
}
