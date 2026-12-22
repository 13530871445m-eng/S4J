const FONT = { ascii: 'Arial', hAnsi: 'Arial', eastAsia: 'Microsoft YaHei' }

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

function text(value, maxLength = 1600) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return ''
  return String(value).slice(0, maxLength)
}

function listValue(item) {
  if (Array.isArray(item)) return `${text(item[0])}${item[1] == null ? '' : `（${text(item[1])}）`}`
  if (item && typeof item === 'object') return text(item.label || item.value || item.name || item.accidentType || item.id)
  return text(item)
}

function telemetrySourceText(sourceType) {
  return { real: '现场遥测', simulation: '仿真数据', replay: '历史回放' }[sourceType] || '数据来源待确认'
}

export async function createWorkbenchReportDocx(bundle) {
  if (!bundle?.accident || !bundle?.analysis || !bundle?.warning || !bundle?.trace || !bundle?.prediction || !bundle?.occurrenceRisk || !Array.isArray(bundle?.limitations)) {
    throw new Error('分析包不完整，无法生成报告。')
  }

  const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await loadDocx()
  const run = (value, options = {}) => new TextRun({ text: text(value), font: FONT, size: 22, ...options })
  const paragraph = (value, options = {}) => new Paragraph({ children: [run(value, options)], spacing: { after: 100 } })
  const heading = (value, level = HeadingLevel.HEADING_1) => new Paragraph({
    heading: level,
    spacing: { before: 220, after: 120 },
    children: [run(value, { bold: true, size: level === HeadingLevel.HEADING_1 ? 30 : 25, color: '0F4C5C' })]
  })
  const limitationParagraphs = (items = []) => items.map((item) => paragraph(`- ${text(item)}`))

  const children = [
    new Paragraph({ alignment: 'center', spacing: { before: 300, after: 220 }, children: [run('S4J 事故安全分析报告', { bold: true, size: 40, color: '0F4C5C' })] }),
    paragraph(`事故编号：${text(bundle.accident.id)}`),
    paragraph(`事故名称：${text(bundle.accident.accidentName)}`),
    paragraph(`事故类型：${text(bundle.accident.accidentType)}；发生时间：${text(bundle.accident.occurredAt) || '未记录'}；主要设备：${text(bundle.accident.equipment) || '未记录'}`),
    paragraph(`数据集签名：${text(bundle.meta?.datasetSignature)}`),
    paragraph(`算法版本：${text(bundle.meta?.algorithmVersion)}；结果来源：${text(bundle.meta?.source)}；结果状态：${text(bundle.meta?.resultStatus)}`),
    heading('事故分析'),
    paragraph(`分析状态：${text(bundle.analysis.status)}；严重程度索引：${text(bundle.analysis.severityIndex)}；风险等级：${text(bundle.analysis.riskLevel)}`),
    paragraph(`关键因素：${(bundle.analysis.keyFactors || []).slice(0, 12).map(listValue).filter(Boolean).join('；') || '未识别'}`)
  ]

  for (const evidence of (bundle.analysis.evidence || []).slice(0, 30)) {
    children.push(paragraph(`证据：${text(evidence.id)}；来源：${text(evidence.sourceRef)}；字段：${text(evidence.sourceField)}；内容：${text(evidence.text)}；验证状态：${text(evidence.validationStatus)}`))
  }

  if (bundle.historicalRisk) {
    const historical = bundle.historicalRisk
    children.push(heading('历史风险态势'))
    children.push(paragraph(`历史事故样本：${text(historical.sampleCount)}；死亡人数：${text(historical.deaths)}；受伤人数：${text(historical.injuries)}；AcciMap 覆盖率：${text(historical.accimapCoverage?.completeRate)}%（${text(historical.accimapCoverage?.completeCount)} 条按真实层级达到至少 4 层）`))
    children.push(heading('事故等级分布', HeadingLevel.HEADING_2))
    children.push(paragraph(`判定依据：${text(historical.meta?.accidentGradeStandard) || '国务院令第493号第三条'}；推测记录：${text(historical.accidentGradeInferenceCount) || '0'} 条`))
    for (const item of (historical.riskDistribution || []).slice(0, 4)) {
      children.push(paragraph(`事故等级：${text(item.level)}；样本数：${text(item.count)}；占比：${text(item.percentage)}%`))
    }
    if (Array.isArray(historical.standardRiskDistribution) && historical.standardRiskDistribution.length) {
      children.push(heading('标准风险（L×C）', HeadingLevel.HEADING_2))
      for (const item of historical.standardRiskDistribution.slice(0, 4)) {
        children.push(paragraph(`标准风险：${text(item.level)}；样本数：${text(item.count)}；占比：${text(item.percentage)}%`))
      }
    }
  }

  const snapshot = bundle.warning.snapshot || { signals: [] }
  children.push(heading('监测预警'))
  children.push(paragraph(`数据来源：${telemetrySourceText(snapshot.sourceType || bundle.warning.source)}（${text(snapshot.sourceType || bundle.warning.source)}）；场景：${text(snapshot.scenarioId) || '未提供'}；固定种子：${text(snapshot.seed) || '未提供'}；生成时间：${text(snapshot.timestamp)}；数据质量：${text(snapshot.quality) || '未说明'}`))
  for (const signal of (snapshot.signals || []).slice(0, 20)) {
    children.push(paragraph(`${text(signal.name)}：${text(signal.value)} ${text(signal.unit)}；状态：${text(signal.status)}；阈值：${text(signal.threshold)}；阈值来源：${text(signal.thresholdSource)}`))
  }
  const warningEvents = bundle.warning.events || bundle.warnings || []
  if (warningEvents.length) {
    children.push(heading('预警事件与处置审计'))
    for (const event of warningEvents.slice(0, 30)) {
      children.push(paragraph(`预警事件：${text(event.id || event.eventKey)}；级别：${text(event.severity)}；状态：${text(event.state)}；首次发现：${text(event.firstSeenAt)}；最近更新：${text(event.lastSeenAt)}；确认人：${text(event.acknowledgedBy) || '未确认'}`))
      for (const node of (event.candidateNodes || []).slice(0, 12)) {
        children.push(paragraph(`候选 AcciMap 原因：${text(node.label || node.name)}；映射方法：${text(node.mappingMethod) || '未登记'}；验证状态：${text(node.validationStatus) || '研究状态'}`))
      }
      for (const action of (event.actions || []).slice(0, 12)) {
        children.push(paragraph(`处置动作：${text(action.actionType || action.type)}；执行人：${text(action.actorId) || '未登记'}；说明：${text(action.note)}`))
      }
    }
  }

  children.push(heading('事故溯源'))
  children.push(paragraph(`分析状态：${text(bundle.trace.status)}；来源：${text(bundle.trace.source)}；方法：${text(bundle.trace.method)}`))
  if (Array.isArray(bundle.trace.accimapLayers) && bundle.trace.accimapLayers.length) {
    children.push(heading('AcciMap 六层链路'))
    for (const layer of bundle.trace.accimapLayers.slice(0, 6)) {
      children.push(paragraph(`第 ${text(layer.levelId)} 层：${text(layer.levelLabel)}；数据状态：${text(layer.dataStatus) || '未说明'}`))
      for (const node of (layer.nodes || []).slice(0, 20)) {
        children.push(paragraph(`层链节点：${text(node.label || node.name)}；证据引用：${(node.evidenceRefs || []).map(text).join('、') || '未列出'}；来源字段：${text(node.sourceField) || '未登记'}；验证状态：${text(node.validationStatus) || '未说明'}`))
      }
    }
  }
  for (const node of (bundle.trace.graph?.nodes || []).slice(0, 25)) {
    children.push(paragraph(`事实节点：${text(node.label)}；来源字段：${text(node.sourceField)}；证据引用：${(node.evidenceRefs || []).map(text).join('、') || '未列出'}；验证状态：${text(node.validationStatus)}`))
  }
  for (const similar of (bundle.trace.similarCases || []).slice(0, 8)) {
    children.push(paragraph(`相似案例：${text(similar.name)}（ID ${text(similar.id)}，排序分数 ${text(similar.score)}，类型 ${text(similar.scoreKind)}）`))
  }

  children.push(heading('后果预测'))
  children.push(paragraph(`分析状态：${text(bundle.prediction.status)}；来源：${text(bundle.prediction.source)}；匹配样本：${text(bundle.prediction.sampleCount)}；方法：${text(bundle.prediction.method)}`))
  for (const prediction of (bundle.prediction.predictions || []).slice(0, 12)) {
    children.push(paragraph(`后果类型：${text(prediction.accidentType)}；历史经验占比：${text(prediction.empiricalShare)}；Wilson 区间：[${text(prediction.shareInterval?.lower)}, ${text(prediction.shareInterval?.upper)}]；样本数：${text(prediction.sampleCount)}`))
  }

  children.push(heading('设备事故发生概率'))
  children.push(paragraph(`状态：${text(bundle.occurrenceRisk.status)}；缺失条件：${(bundle.occurrenceRisk.missing || []).map(text).join('、') || '无'}`))
  if (bundle.occurrenceRisk.probability != null) {
    children.push(paragraph(`研究估计：${text(bundle.occurrenceRisk.probability)}；方法：${text(bundle.occurrenceRisk.method) || 'poisson-exposure-rate'}。该值尚未完成概率校准。`))
  }

  children.push(heading('模型与来源'))
  for (const model of (bundle.meta?.modelRecords || [])) {
    children.push(paragraph(`模型：${text(model.id)} ${text(model.version)}；任务：${text(model.task)}；发布状态：${text(model.releaseStatus)}；验证报告：${text(model.validationReportId) || '无'}`))
  }
  for (const source of (bundle.meta?.sourceRecords || [])) {
    children.push(paragraph(`来源：${text(source.id)}；等级：${text(source.level)}；标题：${text(source.title)}；DOI：${text(source.doi) || '无'}`))
  }

  children.push(heading('适用限制'))
  children.push(...limitationParagraphs(bundle.limitations))
  children.push(heading('报告元数据'))
  children.push(paragraph(`生成时间：${new Date().toISOString()}`))
  children.push(paragraph(`降级状态：${bundle.meta?.fallback ? '是' : '否'}；深度任务状态：${text(bundle.deepVerification?.status)}；说明：${text(bundle.deepVerification?.message) || '无'}`))

  const document = new Document({
    styles: { default: { document: { run: { font: FONT, size: 22 } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 } } },
      children
    }]
  })
  return Packer.toBuffer(document)
}
