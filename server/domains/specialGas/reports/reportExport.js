const FONT = { ascii: 'Arial', hAnsi: 'Arial', eastAsia: 'Microsoft YaHei' }

function cellText(value) {
  if (value == null || value === '') return '—'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '—'
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (Array.isArray(value)) return value.map((item) => cellText(item)).filter((item) => item !== '—').join('、') || '—'
  if (typeof value === 'object') {
    return Object.entries(value)
      .filter(([, item]) => item != null && item !== '')
      .map(([key, item]) => `${key}=${cellText(item)}`)
      .join('；') || '—'
  }
  return String(value).replace(/(^|[^A-Za-z0-9])[A-Za-z]:[\\/](?![\\/])[^\s"'<>|,;)\]]*/g, '$1[path omitted]')
}

function statusText(value) {
  if (value === 'candidate') return '待原件核验 (candidate)'
  if (value === 'simulation') return '仿真数据'
  if (value === 'complete') return '已完成'
  if (value === 'invalid-independence') return '独立性无效'
  return cellText(value)
}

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

function peak(values) {
  const numbers = (values || []).map(Number).filter(Number.isFinite)
  return numbers.length ? Math.max(...numbers) : null
}

function tradeoffSummaryLines(tradeoff) {
  const recommended = tradeoff?.recommended
  if (!recommended) return []
  const lines = [`权衡建议：${recommended.voting} @ ${recommended.detectorLocation}`]
  if (recommended.tripTimeSeconds != null) lines.push(`切源时刻：${recommended.tripTimeSeconds} s`)
  if (recommended.spuriousTripScore != null) lines.push(`误切评分：${recommended.spuriousTripScore}`)
  if (recommended.pfdScore != null) lines.push(`拒动 PFD 评分：${recommended.pfdScore}`)
  if (Array.isArray(tradeoff.candidates) && tradeoff.candidates.length) lines.push(`候选数量：${tradeoff.candidates.length}`)
  if (tradeoff.rescanCount) lines.push(`重扫次数：${tradeoff.rescanCount}`)
  return lines
}

function uncertaintySummaryLines(uncertainty) {
  if (!uncertainty || typeof uncertainty !== 'object') return ['未提供独立不确定性区间。']
  const lines = []
  if (uncertainty.status) lines.push(`状态：${uncertainty.status}`)
  if (uncertainty.method) lines.push(`方法：${uncertainty.method}`)
  if (uncertainty.iterations != null) lines.push(`抽样次数：${uncertainty.iterations}`)
  if (uncertainty.p5 != null || uncertainty.p50 != null || uncertainty.p95 != null) {
    lines.push(`P5/P50/P95：${uncertainty.p5 ?? '—'} / ${uncertainty.p50 ?? '—'} / ${uncertainty.p95 ?? '—'}`)
  }
  const top = (uncertainty.sensitivityRanking || []).slice(0, 3)
  if (top.length) lines.push(`敏感参数：${top.map((item) => `${item.parameter} ρ=${Number(item.spearmanRho).toFixed(3)}`).join('；')}`)
  for (const limitation of uncertainty.limitations || []) lines.push(`限制：${limitation}`)
  return lines.length ? lines : ['未提供独立不确定性区间。']
}

export async function createSpecialGasReportDocx({
  run,
  compareRun = null,
  scenario,
  evidence = [],
  models = [],
  sources = [],
  relatedCases = [],
  measures = [],
  sections = null,
  chartPng = null
} = {}) {
  if (!run || !['complete', 'partial'].includes(run.status)) throw new Error('只有 complete 或 partial 运行可以导出报告。')
  const { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType, BorderStyle, ImageRun } = await loadDocx()
  const border = { style: BorderStyle.SINGLE, size: 4, color: '0F4C5C' }
  const borders = { top: border, bottom: border, left: border, right: border }
  const paragraph = (value) => new Paragraph({ children: [new TextRun({ text: cellText(value), font: FONT, size: 22 })], spacing: { after: 100 } })
  const heading = (value) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: value, bold: true, font: FONT, size: 30, color: '0F4C5C' })] })
  const cell = (value, header = false) => new TableCell({
    borders,
    width: { size: 2400, type: WidthType.DXA },
    children: [new Paragraph({ children: [new TextRun({ text: cellText(value), bold: header, font: FONT, size: 20 })] })]
  })
  const table = (headers, rows) => new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ children: headers.map((item) => cell(item, true)) }),
      ...(rows.length ? rows : [headers.map((_, index) => (index === 0 ? '—' : index === 1 ? '无记录' : '—'))]).map((row) => new TableRow({ children: headers.map((_, index) => cell(row[index])) }))
    ]
  })
  const include = (name) => !sections || sections.includes(name)
  const result = run.result || {}
  const compare = compareRun?.result || null
  const telemetry = scenario?.input?.telemetry || result.telemetry || {}
  const children = [
    heading('S4J 半导体特气安全分析报告'),
    paragraph('研究级工程分析；仿真数据不代表现场观测；不控制现场设备。'),
    paragraph('待原件核验 (candidate)：未完成人工原件签字的来源不得作为正式发布依据。')
  ]

  if (include('scenario')) {
    children.push(heading('场景输入'), table(
      ['项目', '内容'],
      [
        ['场景 ID', scenario?.id],
        ['输入快照哈希', run.inputHash],
        ['来源', telemetry.sourceType === 'simulation' ? '仿真数据' : statusText(telemetry.sourceType || result.sourceType || 'simulation')],
        ['场景标识', telemetry.scenarioId],
        ['种子', telemetry.seed]
      ]
    ))
  }
  if (include('consequence')) {
    const consequenceHeaders = compare ? ['项目', '工况 A', '对照工况 B'] : ['项目', '工况 A']
    const consequenceRows = [
      ['质量流率 kg/s', result.release?.massFlowKgS, compare?.release?.massFlowKgS],
      ['累计释放量 kg', result.concentration?.releasedMassKg?.at?.(-1), compare?.concentration?.releasedMassKg?.at?.(-1)],
      ['房间峰值 ppm', peak(result.concentration?.roomPpm), peak(compare?.concentration?.roomPpm)],
      ['气柜峰值 ppm', peak(result.concentration?.cabinetPpm), peak(compare?.concentration?.cabinetPpm)],
      ['释放模式', result.release?.mode, compare?.release?.mode]
    ].map((row) => (compare ? row : row.slice(0, 2)))
    children.push(heading('泄漏与浓度'), table(consequenceHeaders, consequenceRows))
    if (chartPng) {
      children.push(new Paragraph({
        children: [new ImageRun({ data: chartPng, transformation: { width: 540, height: 236 }, type: 'png' })],
        spacing: { after: 120 }
      }))
    }
  }
  if (include('compare') && compare && !include('consequence')) {
    children.push(heading('工况 A/B 对照'), table(
      ['项目', '工况 A', '对照工况 B'],
      [
        ['质量流率 kg/s', result.release?.massFlowKgS, compare.release?.massFlowKgS],
        ['房间峰值 ppm', peak(result.concentration?.roomPpm), peak(compare.concentration?.roomPpm)],
        ['气柜峰值 ppm', peak(result.concentration?.cabinetPpm), peak(compare.concentration?.cabinetPpm)]
      ]
    ))
  }
  if (include('interlock')) {
    children.push(heading('联锁时间线'), table(
      ['事件', '时间 s', '来源'],
      (result.interlock?.events || []).map((event) => [event.kind, event.timeSeconds, event.source])
    ))
    if (result.tradeoff?.recommended) {
      for (const line of tradeoffSummaryLines(result.tradeoff)) children.push(paragraph(line))
    }
    if (result.compliance?.rules) {
      children.push(heading('规范符合性'), table(
        ['规则', '状态', '说明'],
        result.compliance.rules.map((rule) => [rule.id, rule.status, rule.detail])
      ))
    }
  }
  if (include('fmea')) {
    children.push(heading('FMEA'), table(
      ['部件', '失效模式', '排序分值'],
      (result.fmea?.rows || []).map((row) => [row.component, row.failureMode, row.rankingScore])
    ))
  }
  if (include('hazop')) {
    children.push(heading('HAZOP'), table(
      ['偏差', '后果', '来源'],
      (result.hazop?.deviations || []).map((row) => [row.deviation, row.consequences, `${row.sourceRef || ''} ${row.sourceLocator || ''}`.trim()])
    ))
  }
  if (include('lopa')) {
    children.push(heading('LOPA'), table(
      ['项目', '内容'],
      [
        ['状态', statusText(result.lopa?.status)],
        ['缓解后频率', result.lopa?.mitigatedFrequencyPerYear],
        ['独立性违规', (result.lopa?.independenceViolations || []).map((item) => item.group)]
      ]
    ))
  }
  if (include('evidence')) {
    children.push(heading('证据来源'), table(
      ['来源', '定位', '核验状态', '内容'],
      evidence.map((item) => [item.sourceRef, item.sourceLocator, statusText(item.validationStatus), item.text])
    ))
    children.push(heading('来源目录'), table(
      ['编号', '标题', '发布机构', '核验状态'],
      sources.map((source) => [source.id, source.title, source.publisher, statusText(source.verificationStatus)])
    ))
    children.push(heading('关联整改与案例'), table(
      ['类型', '标识', '摘要'],
      [
        ...measures.map((item) => ['整改', item.id, item.content || item.status]),
        ...relatedCases.map((item) => ['案例', item.accidentId, item.title])
      ]
    ))
  }
  if (measures.length && !include('evidence')) {
    children.push(heading('关联整改'), table(
      ['标识', '摘要'],
      measures.map((item) => [item.id, item.content || item.status])
    ))
  }
  children.push(heading('模型与版本'), table(
    ['模型', '版本', '发布状态'],
    models.map((model) => [model.id, model.version, statusText(model.releaseStatus)])
  ))
  children.push(heading('不确定性'), ...uncertaintySummaryLines(result.uncertainty).map(paragraph))
  children.push(heading('适用限制'), ...(result.limitations || ['研究级结果不代表现场验证。']).map((item) => paragraph(`- ${cellText(item)}`)))
  children.push(heading('报告元数据'), paragraph(`运行 ID：${cellText(run.id)}；模型版本：${cellText(run.modelVersion)}；结果哈希：${cellText(run.resultHash)}；报告状态：${statusText(run.status)}`))
  return Packer.toBuffer(new Document({ styles: { default: { document: { run: { font: FONT, size: 22 } } } }, sections: [{ children }] }))
}
