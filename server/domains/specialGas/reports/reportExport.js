const FONT = { ascii: 'Arial', hAnsi: 'Arial', eastAsia: 'Microsoft YaHei' }
const safe = (value) => value == null ? '' : typeof value === 'object' ? JSON.stringify(value).slice(0, 1600) : String(value).replace(/[A-Z]:\\/g, '[path omitted]')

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

export async function createSpecialGasReportDocx({ run, scenario, evidence = [], models = [], sources = [] } = {}) {
  if (!run || !['complete', 'partial'].includes(run.status)) throw new Error('只有 complete 或 partial 运行可以导出报告。')
  const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await loadDocx()
  const paragraph = (value) => new Paragraph({ children: [new TextRun({ text: safe(value), font: FONT, size: 22 })], spacing: { after: 100 } })
  const heading = (value) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: value, bold: true, font: FONT, size: 30, color: '0F4C5C' })] })
  const result = run.result || {}
  const telemetry = scenario?.input?.telemetry || result.telemetry || {}
  const sections = [
    heading('S4J 半导体特气安全分析报告'),
    heading('报告边界'), paragraph('研究级工程分析；仿真数据不代表现场观测；不控制现场设备。'),
    heading('场景输入'), paragraph(`场景 ID：${safe(scenario?.id)}；输入快照哈希：${safe(run.inputHash)}；来源：${safe(telemetry.sourceType || result.sourceType || 'simulation')}；场景标识：${safe(telemetry.scenarioId)}；种子：${safe(telemetry.seed)}`),
    heading('遥测来源'), paragraph(`遥测来源类型：${safe(telemetry.sourceType || 'simulation')}；${telemetry.sourceType === 'simulation' ? '仿真数据' : '数据回放'}；生成时间：${safe(telemetry.generatedAt || '记录于运行快照')}`),
    heading('泄漏与浓度'), paragraph(`质量流率：${safe(result.release?.massFlowKgS)} kg/s；累计释放量：${safe(result.concentration?.releasedMassKg?.at?.(-1))} kg；峰值浓度：${safe(Math.max(0, ...(result.concentration?.roomPpm || [0])))} ppm`),
    heading('联锁时间线'), paragraph(`事件：${safe(result.interlock?.events || [])}`),
    heading('FMEA'), paragraph(`条目：${safe(result.fmea?.rows || [])}`),
    heading('HAZOP'), paragraph(`偏差：${safe(result.hazop?.deviations || [])}`),
    heading('LOPA'), paragraph(`状态：${safe(result.lopa?.status)}；缓解后频率：${safe(result.lopa?.mitigatedFrequencyPerYear)}`),
    heading('AcciMap/Bow-tie'), paragraph(`因果图节点：${safe(result.graph?.nodes || [])}；边：${safe(result.graph?.edges || [])}`),
    heading('证据来源')
  ]
  for (const item of evidence) sections.push(paragraph(`来源：${safe(item.sourceRef)}；定位：${safe(item.sourceLocator)}；核验状态：${safe(item.validationStatus)}；内容：${safe(item.text)}`))
  sections.push(heading('模型与版本'), paragraph(`模型版本：${safe(run.modelVersion)}`))
  for (const model of models) sections.push(paragraph(`${safe(model.id)} / ${safe(model.version)} / 发布状态 ${safe(model.releaseStatus)}`))
  sections.push(heading('来源目录'))
  for (const source of sources) sections.push(paragraph(`${safe(source.id)}：${safe(source.title)}；发布机构：${safe(source.publisher)}；版本：${safe(source.version)}；核验状态：${safe(source.verificationStatus)}`))
  sections.push(heading('不确定性'), paragraph(safe(result.uncertainty || '未提供独立不确定性区间。')))
  sections.push(heading('适用限制'), ...(result.limitations || []).map((item) => paragraph(`- ${safe(item)}`)))
  sections.push(heading('报告元数据'), paragraph(`运行 ID：${safe(run.id)}；结果哈希：${safe(run.resultHash)}；报告状态：${safe(run.status)}`))
  return Packer.toBuffer(new Document({ styles: { default: { document: { run: { font: FONT, size: 22 } } } }, sections: [{ children: sections }] }))
}
