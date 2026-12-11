import {
  Document, Paragraph, TextRun, Table, TableCell, TableRow, WidthType,
  AlignmentType, BorderStyle, HeadingLevel, convertInchesToTwip
} from 'docx'
import { Packer } from 'docx'

function createCell(text, options = {}) {
  const { bold = false, width = 100, colSpan = 1, fill = null } = options
  return new TableCell({
    children: [new Paragraph({
      children: [new TextRun({ text: String(text), bold, font: { name: 'Microsoft YaHei' }, size: 20 })],
      alignment: AlignmentType.CENTER,
    })],
    width: { size: width, type: WidthType.PERCENTAGE },
    columnSpan: colSpan,
    shading: fill ? { fill } : undefined,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 1, color: '999999' },
      bottom: { style: BorderStyle.SINGLE, size: 1, color: '999999' },
      left: { style: BorderStyle.SINGLE, size: 1, color: '999999' },
      right: { style: BorderStyle.SINGLE, size: 1, color: '999999' },
    },
  })
}

function createHeaderCell(text, options = {}) {
  return createCell(text, { bold: true, fill: '1A3A5C', ...options })
}

function formatPercent(value) {
  if (value == null || Number.isNaN(Number(value))) return '--'
  return `${(Number(value) * 100).toFixed(1)}%`
}

function getThreatChainText(item) {
  const threats = item?.bowtieLeft?.threats || []
  if (threats.length === 0) return '未匹配到可靠威胁链路'
  return threats.map((threat) => threat.label).join(' -> ')
}

function getPreventiveBarrierText(item) {
  const barriers = item?.bowtieLeft?.preventiveBarriers || []
  if (barriers.length === 0) return '暂无预防屏障'
  return barriers.map((barrier) => `${barrier.type}:${barrier.label}`).join('；')
}

function getBarrierHealthText(item) {
  const barriers = item?.bowtieLeft?.preventiveBarriers || []
  if (barriers.length === 0) return '--'
  return barriers.map((barrier) => `${barrier.type}:${formatPercent(barrier.healthScore)}`).join('；')
}

function getResponsibleText(item) {
  if (item?.responsible) return item.responsible
  const owners = [
    item?.workshopResponsible ? `车间：${item.workshopResponsible}` : '',
    item?.teamResponsible ? `班组：${item.teamResponsible}` : ''
  ].filter(Boolean)
  return owners.join('；') || '未指定'
}

function getResidualLevel(item) {
  return item.residualRiskLevel || item.level || '蓝'
}

function createRiskTableRows(items, levelLabel) {
  const rows = []

  rows.push(new TableRow({
    children: [
      createHeaderCell(`${levelLabel}残余风险清单`, { width: 100, colSpan: 10 }),
    ],
  }))

  rows.push(new TableRow({
    children: [
      createHeaderCell('序号', { width: 5 }),
      createHeaderCell('风险点', { width: 12 }),
      createHeaderCell('顶事件', { width: 12 }),
      createHeaderCell('威胁链', { width: 17 }),
      createHeaderCell('预防屏障', { width: 16 }),
      createHeaderCell('屏障健康度', { width: 12 }),
      createHeaderCell('屏障失效概率', { width: 10 }),
      createHeaderCell('初始风险', { width: 6 }),
      createHeaderCell('残余风险', { width: 6 }),
      createHeaderCell('责任人', { width: 14 }),
    ],
  }))

  items.forEach((item, idx) => {
    rows.push(new TableRow({
      children: [
        createCell(idx + 1, { width: 5 }),
        createCell(item.name || '—', { width: 12 }),
        createCell(item?.bowtieLeft?.topEvent || item.name || '—', { width: 12 }),
        createCell(getThreatChainText(item), { width: 17 }),
        createCell(getPreventiveBarrierText(item), { width: 16 }),
        createCell(getBarrierHealthText(item), { width: 12 }),
        createCell(formatPercent(item.barrierFailureProbability), { width: 10 }),
        createCell(item.initialRiskValue ?? '—', { width: 6 }),
        createCell(item.residualRiskValue ?? '—', { width: 6 }),
        createCell(getResponsibleText(item), { width: 14 }),
      ],
    }))
  })

  return rows
}

export function generateRiskControlReport(riskPoints, options = {}) {
  const { companyName = '企业名称', date = new Date().toLocaleDateString('zh-CN') } = options

  const redItems = riskPoints.filter((item) => getResidualLevel(item) === '红')
  const orangeItems = riskPoints.filter((item) => getResidualLevel(item) === '橙')
  const yellowItems = riskPoints.filter((item) => getResidualLevel(item) === '黄')
  const blueItems = riskPoints.filter((item) => getResidualLevel(item) === '蓝')

  const distribution = {
    red: redItems.length,
    orange: orangeItems.length,
    yellow: yellowItems.length,
    blue: blueItems.length,
  }

  const children = []

  children.push(new Paragraph({
    children: [new TextRun({ text: 'Bow-tie 左侧风险管控清单', bold: true, font: { name: 'Microsoft YaHei' }, size: 44, color: '1A3A5C' })],
    alignment: AlignmentType.CENTER,
    spacing: { before: 600, after: 200 },
  }))

  children.push(new Paragraph({
    children: [new TextRun({ text: companyName, font: { name: 'Microsoft YaHei' }, size: 28 })],
    alignment: AlignmentType.CENTER,
    spacing: { after: 100 },
  }))

  children.push(new Paragraph({
    children: [new TextRun({ text: `编制日期：${date}`, font: { name: 'Microsoft YaHei' }, size: 22, color: '666666' })],
    alignment: AlignmentType.CENTER,
    spacing: { after: 400 },
  }))

  children.push(new Paragraph({
    children: [new TextRun({ text: '一、残余风险分级统计', bold: true, font: { name: 'Microsoft YaHei' }, size: 28, color: '1A3A5C' })],
    spacing: { before: 300, after: 200 },
    heading: HeadingLevel.HEADING_1,
  }))

  const statRows = [
    new TableRow({
      children: [
        createHeaderCell('残余风险等级', { width: 25 }),
        createHeaderCell('数量', { width: 25 }),
        createHeaderCell('占比', { width: 25 }),
        createHeaderCell('控制层级', { width: 25 }),
      ],
    }),
    new TableRow({
      children: [
        createCell('红（重大残余风险）', { width: 25 }),
        createCell(distribution.red, { width: 25 }),
        createCell(riskPoints.length > 0 ? ((distribution.red / riskPoints.length) * 100).toFixed(1) + '%' : '0%', { width: 25 }),
        createCell('公司级', { width: 25 }),
      ],
    }),
    new TableRow({
      children: [
        createCell('橙（较大残余风险）', { width: 25 }),
        createCell(distribution.orange, { width: 25 }),
        createCell(riskPoints.length > 0 ? ((distribution.orange / riskPoints.length) * 100).toFixed(1) + '%' : '0%', { width: 25 }),
        createCell('厂级', { width: 25 }),
      ],
    }),
    new TableRow({
      children: [
        createCell('黄（一般残余风险）', { width: 25 }),
        createCell(distribution.yellow, { width: 25 }),
        createCell(riskPoints.length > 0 ? ((distribution.yellow / riskPoints.length) * 100).toFixed(1) + '%' : '0%', { width: 25 }),
        createCell('车间级', { width: 25 }),
      ],
    }),
    new TableRow({
      children: [
        createCell('蓝（低残余风险）', { width: 25 }),
        createCell(distribution.blue, { width: 25 }),
        createCell(riskPoints.length > 0 ? ((distribution.blue / riskPoints.length) * 100).toFixed(1) + '%' : '0%', { width: 25 }),
        createCell('班组级', { width: 25 }),
      ],
    }),
  ]

  children.push(new Table({
    rows: statRows,
    width: { size: 100, type: WidthType.PERCENTAGE },
  }))

  children.push(new Paragraph({ text: '', spacing: { after: 300 } }))

  if (redItems.length > 0) {
    children.push(new Paragraph({
      children: [new TextRun({ text: '二、重大残余风险（红色）清单', bold: true, font: { name: 'Microsoft YaHei' }, size: 28, color: 'd32f2f' })],
      spacing: { before: 300, after: 200 },
      heading: HeadingLevel.HEADING_1,
    }))
    children.push(new Table({
      rows: createRiskTableRows(redItems, '重大'),
      width: { size: 100, type: WidthType.PERCENTAGE },
    }))
    children.push(new Paragraph({ text: '', spacing: { after: 300 } }))
  }

  if (orangeItems.length > 0) {
    children.push(new Paragraph({
      children: [new TextRun({ text: '三、较大残余风险（橙色）清单', bold: true, font: { name: 'Microsoft YaHei' }, size: 28, color: 'f57c00' })],
      spacing: { before: 300, after: 200 },
      heading: HeadingLevel.HEADING_1,
    }))
    children.push(new Table({
      rows: createRiskTableRows(orangeItems, '较大'),
      width: { size: 100, type: WidthType.PERCENTAGE },
    }))
    children.push(new Paragraph({ text: '', spacing: { after: 300 } }))
  }

  if (yellowItems.length > 0) {
    children.push(new Paragraph({
      children: [new TextRun({ text: '四、一般残余风险（黄色）清单', bold: true, font: { name: 'Microsoft YaHei' }, size: 28, color: 'fbc02d' })],
      spacing: { before: 300, after: 200 },
      heading: HeadingLevel.HEADING_1,
    }))
    children.push(new Table({
      rows: createRiskTableRows(yellowItems, '一般'),
      width: { size: 100, type: WidthType.PERCENTAGE },
    }))
    children.push(new Paragraph({ text: '', spacing: { after: 300 } }))
  }

  if (blueItems.length > 0) {
    children.push(new Paragraph({
      children: [new TextRun({ text: '五、低残余风险（蓝色）清单', bold: true, font: { name: 'Microsoft YaHei' }, size: 28, color: '1976d2' })],
      spacing: { before: 300, after: 200 },
      heading: HeadingLevel.HEADING_1,
    }))
    children.push(new Table({
      rows: createRiskTableRows(blueItems, '低'),
      width: { size: 100, type: WidthType.PERCENTAGE },
    }))
    children.push(new Paragraph({ text: '', spacing: { after: 300 } }))
  }

  children.push(new Paragraph({
    children: [new TextRun({ text: '说明', bold: true, font: { name: 'Microsoft YaHei' }, size: 22 })],
    spacing: { before: 400, after: 100 },
  }))

  children.push(new Paragraph({
    children: [new TextRun({ text: '1. 本清单采用 Bow-tie 左侧“威胁 -> 预防屏障 -> 顶事件”模型，风险点按残余风险值排序。', font: { name: 'Microsoft YaHei' }, size: 20 })],
    spacing: { after: 60 },
  }))
  children.push(new Paragraph({
    children: [new TextRun({ text: '2. 威胁链优先来自 AcciMap 因果记录或瀑布链路匹配结果；未可靠匹配时，残余风险回退为初始风险。', font: { name: 'Microsoft YaHei' }, size: 20 })],
    spacing: { after: 60 },
  }))
  children.push(new Paragraph({
    children: [new TextRun({ text: '3. 屏障失效概率采用各预防屏障失效概率独立串联连乘：Π(1 - healthScore_i)。', font: { name: 'Microsoft YaHei' }, size: 20 })],
    spacing: { after: 60 },
  }))
  children.push(new Paragraph({
    children: [new TextRun({ text: '4. 穿透概率 = threatProbability × barrierFailureProbability；残余风险值 = initialRiskValue × barrierFailureProbability。', font: { name: 'Microsoft YaHei' }, size: 20 })],
    spacing: { after: 60 },
  }))
  children.push(new Paragraph({
    children: [new TextRun({ text: '5. 本期仅纳入工程技术、管理、培训三类预防屏障以及 generic 兜底屏障；个体防护和应急处置字段保留，但不参与左侧残余风险计算。', font: { name: 'Microsoft YaHei' }, size: 20 })],
    spacing: { after: 60 },
  }))

  const doc = new Document({
    sections: [{
      properties: {
        page: {
          margin: {
            top: convertInchesToTwip(0.8),
            right: convertInchesToTwip(0.8),
            bottom: convertInchesToTwip(0.8),
            left: convertInchesToTwip(0.8),
          },
        },
      },
      children,
    }],
  })

  return Packer.toBlob(doc)
}

export async function downloadRiskControlReport(riskPoints, filename = 'Bow-tie左侧风险管控清单.docx') {
  const blob = await generateRiskControlReport(riskPoints)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

// ==================== 事故溯源报告 ====================

function traceP(text, opts = {}) {
  return new Paragraph({
    spacing: { after: 80, line: 340 },
    children: [new TextRun({ text, font: { name: 'Microsoft YaHei' }, size: 20, ...opts })]
  })
}

function traceBoldP(boldText, normalText) {
  return new Paragraph({
    spacing: { after: 80, line: 340 },
    children: [
      new TextRun({ text: boldText, font: { name: 'Microsoft YaHei' }, size: 20, bold: true }),
      new TextRun({ text: normalText, font: { name: 'Microsoft YaHei' }, size: 20 }),
    ]
  })
}

function traceH2(text, color = '1A3A5C') {
  return new Paragraph({
    spacing: { before: 300, after: 160 },
    children: [new TextRun({ text, font: { name: 'Microsoft YaHei' }, size: 26, bold: true, color })],
    heading: HeadingLevel.HEADING_2,
  })
}

function traceH3(text, color = '333333') {
  return new Paragraph({
    spacing: { before: 200, after: 100 },
    children: [new TextRun({ text, font: { name: 'Microsoft YaHei' }, size: 22, bold: true, color })],
    heading: HeadingLevel.HEADING_3,
  })
}

function traceKV(key, value) {
  return new Paragraph({
    spacing: { after: 60, line: 320 },
    children: [
      new TextRun({ text: key + '：', font: { name: 'Microsoft YaHei' }, size: 20, bold: true, color: '666666' }),
      new TextRun({ text: String(value || '—'), font: { name: 'Microsoft YaHei' }, size: 20 }),
    ]
  })
}

function traceBullet(text) {
  return new Paragraph({
    spacing: { after: 60, line: 320 },
    indent: { left: 400 },
    children: [new TextRun({ text: '• ' + text, font: { name: 'Microsoft YaHei' }, size: 20 })]
  })
}

function traceSeparator() {
  return new Paragraph({
    spacing: { before: 100, after: 100 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CCCCCC' } },
    children: []
  })
}

function makeTraceTable(rows) {
  return new Table({
    rows: rows.map((row, ri) => new TableRow({
      children: row.map((cell) => new TableCell({
        shading: ri === 0 ? { fill: '1565C0' } : (ri % 2 === 0 ? { fill: 'F5F7FA' } : undefined),
        children: [new Paragraph({
          alignment: ri === 0 ? AlignmentType.CENTER : AlignmentType.LEFT,
          children: [new TextRun({
            text: cell,
            font: { name: 'Microsoft YaHei' },
            size: 20,
            bold: ri === 0,
            color: ri === 0 ? 'FFFFFF' : '333333'
          })]
        })]
      }))
    })),
    width: { size: 100, type: WidthType.PERCENTAGE },
  })
}

function formatMetricPercent(value) {
  if (value == null || value === '' || Number.isNaN(Number(value))) return '--'
  return `${Number(value).toFixed(1)}%`
}

function formatWeight(value) {
  if (value == null || Number.isNaN(Number(value))) return '--'
  return `${Math.round(Number(value) * 100)}%`
}

function formatWeightSummary(profile = {}) {
  return [
    `致因频次 ${formatWeight(profile.causeFrequency)}`,
    `层级频次 ${formatWeight(profile.levelFrequency)}`,
    `映射置信 ${formatWeight(profile.mappingConfidence)}`,
    `严重度 ${formatWeight(profile.severity)}`,
    `监测证据 ${formatWeight(profile.sensorEvidenceBonus)}`
  ].join(' + ')
}

export async function generateTraceReport(traceData) {
  console.log('[traceReport] start', traceData?.accident?.事故名称)
  if (!traceData || !traceData.accident) {
    console.log('[traceReport] no accident data, abort')
    return null
  }
  const a = traceData.accident
  const ra = traceData.riskAssessment || {}
  const review = traceData.accimapConfidenceSummary || {}
  const metrics = traceData.validationMetrics || {}
  const boundary = traceData.methodBoundary || {}
  const inference = traceData.bnInference || {}
  const topSupportingNodes = Array.isArray(inference.topSupportingNodes) ? inference.topSupportingNodes.slice(0, 5) : []
  const weightProfile = inference.weightProfile || {}
  const children = []

  children.push(new Paragraph({
    children: [new TextRun({ text: '事故溯源分析报告', bold: true, font: { name: 'Microsoft YaHei' }, size: 44, color: '1A3A5C' })],
    alignment: AlignmentType.CENTER,
    spacing: { before: 600, after: 100 },
  }))
  children.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 400 },
    children: [new TextRun({ text: `生成日期：${new Date().toLocaleDateString('zh-CN')}`, font: { name: 'Microsoft YaHei' }, size: 20, color: '666666' })],
  }))

  console.log('[traceReport] building sections')

  children.push(traceH2('一、事故基本信息'))
  children.push(traceKV('事故名称', a.事故名称))
  children.push(traceKV('涉事单位', a.涉事单位))
  children.push(traceKV('发生时间', a.发生时间))
  children.push(traceKV('省份', a.省份))
  children.push(traceKV('事故类型', a.事故类型))
  children.push(traceKV('事故等级', a.事故等级))

  children.push(traceH2('二、事故因果链'))
  if (traceData.chain && traceData.chain.length > 0) {
    traceData.chain.forEach(item => {
      children.push(traceBullet(`${item.type}：${item.value}`))
    })
  } else {
    children.push(traceP('暂无可导出的事故因果链。'))
  }

  children.push(traceH2('三、风险画像'))
  children.push(traceKV('画像分', ra.portraitScore))
  children.push(traceKV('风险等级', (ra.riskLevel || '') + '风险'))
  children.push(traceKV('严重度', ra.severityScore))
  children.push(traceKV('死亡人数', ra.deaths))
  children.push(traceKV('受伤人数', ra.injuries))
  children.push(traceKV('经济损失', ra.economicLoss))
  if (ra.note) {
    children.push(traceP(`说明：${ra.note}`))
  }

  children.push(traceH2('四、映射可信度与人工复核'))
  children.push(makeTraceTable([
    ['指标', '结果'],
    ['本案例六层覆盖率', formatMetricPercent(metrics.caseCoverageRate)],
    ['本案例平均置信度', formatMetricPercent(metrics.caseAverageConfidence)],
    ['数据集高置信占比', formatMetricPercent(metrics.datasetHighConfidenceRate)],
    ['数据集平均置信度', formatMetricPercent(metrics.datasetAverageConfidence)],
    ['低置信原因数', String(metrics.lowConfidenceCount ?? 0)],
    ['复核建议', review.reviewHint || '建议人工复核']
  ]))

  if (Array.isArray(review.lowConfidenceCauses) && review.lowConfidenceCauses.length > 0) {
    children.push(traceH3('低置信原因清单'))
    review.lowConfidenceCauses.forEach((item) => {
      children.push(traceBullet(`${item.label}（L${item.levelId}，置信度 ${formatPercent(item.confidence)}）`))
    })
  }

  if (Array.isArray(review.missingLevelIds) && review.missingLevelIds.length > 0) {
    children.push(traceH3('缺失层级提示'))
    children.push(traceP(`当前案例缺失的 AcciMap 层级：${review.missingLevelIds.join('、')}。建议结合案例文本与人工经验补充复核。`))
  }

  children.push(traceH2('五、结论依据'))
  children.push(traceKV('主分析方法', inference.method?.label || 'AcciMap层链启发式推断'))
  children.push(traceKV('权重组成', formatWeightSummary(weightProfile)))

  if (topSupportingNodes.length > 0) {
    children.push(makeTraceTable([
      ['支撑原因', '层级', '后验风险值', '映射置信度', '监测证据'],
      ...topSupportingNodes.map((item) => [
        item.label || '--',
        `L${item.levelId ?? '--'}`,
        formatPercent(item.posterior),
        formatPercent(item.confidence),
        item.evidenceHit ? '命中' : '未命中'
      ])
    ]))

    topSupportingNodes.forEach((item, index) => {
      children.push(traceP(
        `${index + 1}. ${item.label || '--'}：致因频次 ${formatPercent(item.contributions?.causeFrequency)}，` +
        `层级频次 ${formatPercent(item.contributions?.levelFrequency)}，` +
        `映射置信 ${formatPercent(item.contributions?.mappingConfidence)}，` +
        `严重度 ${formatPercent(item.contributions?.severity)}，` +
        `证据加成 ${formatPercent(item.contributions?.sensorEvidenceBonus)}。`
      ))
    })
  } else {
    children.push(traceP('当前案例暂无可导出的层链推断支撑节点。'))
  }

  children.push(traceH2('六、方法边界说明'))
  children.push(traceP(boundary.summary || inference.method?.summary || '当前主流程采用基于经典事故分析理论的可解释工程实现，适合教学演示、事故复盘与方案比选。'))
  ;(boundary.notes || inference.method?.boundaries || []).forEach((note) => {
    children.push(traceBullet(note))
  })

  if (traceData.intervention) {
    children.push(traceH2('七、三级干预协议'))
    children.push(traceKV('干预级别', traceData.intervention.label))
    children.push(traceKV('时限要求', traceData.intervention.period))
    children.push(traceKV('总体措施', traceData.intervention.action))
    if (Array.isArray(traceData.intervention.taskList) && traceData.intervention.taskList.length > 0) {
      traceData.intervention.taskList.forEach((task) => {
        children.push(traceBullet(task))
      })
    }
  }

  console.log('[traceReport] building doc')
  const doc = new Document({
    sections: [{
      properties: {
        page: {
          margin: { top: convertInchesToTwip(0.9), right: convertInchesToTwip(0.8), bottom: convertInchesToTwip(0.8), left: convertInchesToTwip(0.8) }
        },
      },
      children,
    }],
  })

  console.log('[traceReport] calling Packer.toBlob')
  try {
    const blob = await Packer.toBlob(doc)
    console.log('[traceReport] blob ok, size:', blob.size)
    return blob
  } catch (e) {
    console.error('[traceReport] Packer.toBlob failed:', e)
    throw e
  }
}

export async function downloadTraceReport(traceData, filename = '事故溯源分析报告.docx') {
  console.log('[downloadTraceReport] start', filename)
  const blob = await generateTraceReport(traceData)
  if (!blob) {
    console.log('[downloadTraceReport] no blob')
    return
  }
  console.log('[downloadTraceReport] blob size:', blob.size)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  console.log('[downloadTraceReport] download triggered')
}

export async function generateCaseStudyReport(traceData) {
  if (!traceData || !traceData.accident) {
    return null
  }

  const accident = traceData.accident
  const assessment = traceData.integratedAssessment || {}
  const intervention = traceData.intervention || {}
  const relatedAccidents = Array.isArray(traceData.relatedAccidents) ? traceData.relatedAccidents.slice(0, 3) : []

  const children = [
    new Paragraph({
      children: [new TextRun({ text: '化工事故正式案例分析报告', bold: true, font: { name: 'Microsoft YaHei' }, size: 44, color: '1A3A5C' })],
      alignment: AlignmentType.CENTER,
      spacing: { before: 600, after: 120 }
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 320 },
      children: [new TextRun({ text: `生成日期：${new Date().toLocaleDateString('zh-CN')}`, font: { name: 'Microsoft YaHei' }, size: 20, color: '666666' })]
    }),
    traceH2('一、事故基本信息'),
    traceKV('事故名称', accident.事故名称),
    traceKV('发生时间', accident.发生时间),
    traceKV('事故类型', accident.事故类型),
    traceKV('事故等级', accident.事故等级),
    traceKV('涉事单位', accident.涉事单位),
    traceH2('二、核心致因链'),
    ...((traceData.chain || []).map((item) => traceBullet(`${item.type}：${item.value}`))),
    traceH2('三、三级融合评估'),
    makeTraceTable([
      ['评估环节', '关键指标', '结果'],
      ['LEC 初评', 'L/E/C/D', `${assessment.lec?.L ?? '--'} / ${assessment.lec?.E ?? '--'} / ${assessment.lec?.C ?? '--'} / ${assessment.lec?.score ?? '--'}`],
      ['Bow-tie 屏障', '平均健康度', assessment.bowtie?.averageBarrierHealth != null ? `${assessment.bowtie.averageBarrierHealth}%` : '--'],
      ['BN 后验', '样本内后验（非发生概率）', assessment.bn?.posteriorProbability != null ? `${(assessment.bn.posteriorProbability * 100).toFixed(1)}%` : '--'],
      ['综合结论', '治理优先级', assessment.overall?.priority || '--']
    ]),
    traceP(assessment.overall?.summary || '系统已生成三级融合评估结果。'),
    traceH2('四、管控建议'),
    traceKV('干预级别', intervention.label || '--'),
    traceKV('时限要求', intervention.period || '--'),
    traceKV('总体措施', intervention.action || '--'),
    ...((intervention.taskList || []).map((item) => traceBullet(item))),
    traceH2('五、对照案例'),
    ...(relatedAccidents.length > 0
      ? relatedAccidents.map((item) => traceBullet(`${item.事故名称}（相似度 ${item.similarityScore}）`))
      : [traceP('暂无可导出的对照案例。')])
  ]

  const doc = new Document({
    sections: [{
      properties: {
        page: {
          margin: { top: convertInchesToTwip(0.9), right: convertInchesToTwip(0.8), bottom: convertInchesToTwip(0.8), left: convertInchesToTwip(0.8) }
        }
      },
      children
    }]
  })

  return Packer.toBlob(doc)
}

export async function downloadCaseStudyReport(traceData, filename = '正式案例分析报告.docx') {
  const blob = await generateCaseStudyReport(traceData)
  if (!blob) {
    return
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
