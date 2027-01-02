import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPORT_DIR = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_PDF_FONT = path.resolve(REPORT_DIR, '../../../assets/fonts/NotoSansSC-Regular.otf')

let pdfkitModulePromise = null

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

function text(value) {
  if (value == null || value === '') return '—'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '—'
  if (typeof value === 'boolean') return value ? '是' : '否'
  return String(value).replace(/(^|[^A-Za-z0-9])[A-Za-z]:[\\/](?![\\/])[^\s"'<>|,;)\]]*/g, '$1[path omitted]')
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

export async function createSpecialGasReportPdf({
  run,
  compareRun = null,
  scenario,
  evidence = [],
  models = [],
  sources = [],
  relatedCases = [],
  chartPng = null,
  sections = null
} = {}) {
  if (!run || !['complete', 'partial'].includes(run.status)) throw new Error('只有 complete 或 partial 运行可以导出报告。')
  const fontPath = path.resolve(process.env.S4J_PDF_FONT_PATH || DEFAULT_PDF_FONT)
  if (!existsSync(fontPath)) throw new Error(`特气报告 PDF 缺少中文字体：${fontPath}`)
  const PDFDocument = await loadPdfDocument()
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: 'S4J 半导体特气安全分析报告', Author: 'S4J' } })
  const chunks = []
  const done = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  doc.font(fontPath)
  const result = run.result || {}
  const compare = compareRun?.result || null
  const include = (name) => !sections || sections.includes(name)
  const reportSections = []
  let ordinal = 0
  const addSection = (title, lines) => {
    ordinal += 1
    reportSections.push([`${ordinal}. ${title}`, lines])
  }
  if (include('scenario')) {
    addSection('场景输入', [
      `场景 ID：${text(scenario?.id)}`,
      `输入快照哈希：${text(run.inputHash)}`,
      `来源：${scenario?.input?.telemetry?.sourceType === 'simulation' ? '仿真数据' : text(result.sourceType)}`
    ])
  }
  if (include('consequence')) {
    addSection('泄漏与浓度', [
      `质量流率 kg/s：A ${text(result.release?.massFlowKgS)}${compare ? ` / B ${text(compare.release?.massFlowKgS)}` : ''}`,
      `房间峰值 ppm：A ${text(peak(result.concentration?.roomPpm))}${compare ? ` / B ${text(peak(compare.concentration?.roomPpm))}` : ''}`,
      `气柜峰值 ppm：A ${text(peak(result.concentration?.cabinetPpm))}${compare ? ` / B ${text(peak(compare.concentration?.cabinetPpm))}` : ''}`,
      `释放模式：A ${text(result.release?.mode)}${compare ? ` / B ${text(compare.release?.mode)}` : ''}`
    ])
  }
  if (include('compare') && compare && !include('consequence')) {
    addSection('工况 A/B 对照', [
      `质量流率 kg/s：A ${text(result.release?.massFlowKgS)} / B ${text(compare.release?.massFlowKgS)}`,
      `房间峰值 ppm：A ${text(peak(result.concentration?.roomPpm))} / B ${text(peak(compare.concentration?.roomPpm))}`,
      `气柜峰值 ppm：A ${text(peak(result.concentration?.cabinetPpm))} / B ${text(peak(compare.concentration?.cabinetPpm))}`
    ])
  }
  if (include('interlock')) {
    const lines = (result.interlock?.events || []).map((event) => `${text(event.kind)} @ ${text(event.timeSeconds)} s`)
    if (result.tradeoff?.recommended) lines.push(...tradeoffSummaryLines(result.tradeoff).map((line) => text(line)))
    for (const rule of result.compliance?.rules || []) lines.push(`规范 ${text(rule.id)} [${text(rule.status)}] ${text(rule.detail)}`)
    addSection('联锁时间线', lines)
  }
  if (include('fmea')) {
    addSection('FMEA', (result.fmea?.rows || []).map((row) => `${text(row.component)} / ${text(row.failureMode)} / 排序分值 ${text(row.rankingScore)}`))
  }
  if (include('hazop')) {
    addSection('HAZOP', (result.hazop?.deviations || []).map((row) => `${text(row.deviation)}：${text((row.consequences || []).join('、'))}`))
  }
  if (include('lopa')) {
    addSection('LOPA', [
      `状态：${text(result.lopa?.status)}`,
      `缓解后频率：${text(result.lopa?.mitigatedFrequencyPerYear)}`,
      ...(result.lopa?.independenceViolations || []).map((item) => `独立性违规：${text(item.group)} ${text(item.reason)}`)
    ])
  }
  if (include('evidence')) {
    const lines = evidence.slice(0, 12).map((item) => `${text(item.sourceRef)} ${text(item.sourceLocator)}`)
    for (const item of relatedCases) lines.push(`关联案例：${text(item.accidentId)} ${text(item.title)}`)
    if (sources.length) lines.push(`来源目录 ${sources.length} 条，核验状态保持 candidate，除非已完成人工签字。`)
    addSection('证据来源与关联案例', lines)
  }
  addSection('模型与不确定性', [
    ...models.map((model) => `${text(model.id)} ${text(model.version)}`),
    ...uncertaintySummaryLines(result.uncertainty)
  ])
  addSection('适用限制与元数据', [
    ...(result.limitations || ['研究级结果不代表现场验证。']),
    `运行 ID：${text(run.id)}`,
    `模型版本：${text(run.modelVersion)}`,
    `结果哈希：${text(run.resultHash)}`,
    '待原件核验 (candidate)：未完成人工原件签字的来源不得作为正式发布依据。'
  ])
  doc.fontSize(18).text('S4J 半导体特气安全分析报告', { align: 'center' })
  doc.moveDown(0.4)
  doc.fontSize(10).text('研究级工程分析；仿真数据不代表现场观测；不控制现场设备。')
  for (const [heading, lines] of reportSections) {
    doc.moveDown(0.6)
    doc.fontSize(13).text(heading)
    doc.fontSize(10)
    for (const line of (lines.length ? lines : ['无记录'])) doc.text(`- ${text(line)}`)
    if (heading.includes('泄漏与浓度') && chartPng) {
      doc.moveDown(0.3)
      doc.image(chartPng, { fit: [500, 220] })
    }
  }
  doc.end()
  return done
}
