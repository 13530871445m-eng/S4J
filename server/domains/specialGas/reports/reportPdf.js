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
  return String(value).replace(/[A-Z]:\\/g, '[path omitted]')
}

function peak(values) {
  const numbers = (values || []).map(Number).filter(Number.isFinite)
  return numbers.length ? Math.max(...numbers) : null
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
  if (include('scenario')) {
    reportSections.push(['1. 场景输入', [
      `场景 ID：${text(scenario?.id)}`,
      `输入快照哈希：${text(run.inputHash)}`,
      `来源：${scenario?.input?.telemetry?.sourceType === 'simulation' ? '仿真数据' : text(result.sourceType)}`
    ]])
  }
  if (include('consequence')) {
    reportSections.push(['2. 泄漏与浓度', [
      `质量流率 kg/s：${text(result.release?.massFlowKgS)} / 对照 ${text(compare?.release?.massFlowKgS)}`,
      `房间峰值 ppm：${text(peak(result.concentration?.roomPpm))}`,
      `气柜峰值 ppm：${text(peak(result.concentration?.cabinetPpm))}`,
      `释放模式：${text(result.release?.mode)}`
    ]])
  }
  if (include('interlock')) {
    reportSections.push(['3. 联锁时间线', (result.interlock?.events || []).map((event) => `${text(event.kind)} @ ${text(event.timeSeconds)} s`)])
  }
  if (include('fmea') || include('hazop') || include('lopa')) {
    reportSections.push(['4. 屏障评估', [
      `FMEA 行数：${(result.fmea?.rows || []).length}`,
      `HAZOP 偏差：${(result.hazop?.deviations || []).length}`,
      `LOPA 状态：${text(result.lopa?.status)}`,
      `规范符合性：${text(result.compliance?.status)}`
    ]])
  }
  if (include('evidence')) {
    reportSections.push(['5. 证据来源', evidence.slice(0, 12).map((item) => `${text(item.sourceRef)} ${text(item.sourceLocator)}`)])
  }
  reportSections.push(
    ['6. 关联整改与案例', relatedCases.map((item) => `${text(item.accidentId)} ${text(item.title)}`)],
    ['7. 模型与不确定性', models.map((model) => `${text(model.id)} ${text(model.version)}`)],
    ['8. 适用限制与元数据', [
      ...(result.limitations || ['研究级结果不代表现场验证。']),
      `运行 ID：${text(run.id)}`,
      `模型版本：${text(run.modelVersion)}`,
      `结果哈希：${text(run.resultHash)}`,
      '待原件核验 (candidate)：未完成人工原件签字的来源不得作为正式发布依据。'
    ]]
  )
  doc.fontSize(18).text('S4J 半导体特气安全分析报告', { align: 'center' })
  doc.moveDown(0.4)
  doc.fontSize(10).text('研究级工程分析；仿真数据不代表现场观测；不控制现场设备。')
  for (const [heading, lines] of reportSections) {
    doc.moveDown(0.6)
    doc.fontSize(13).text(heading)
    doc.fontSize(10)
    for (const line of (lines.length ? lines : ['无记录'])) doc.text(`- ${text(line)}`)
    if (heading.startsWith('2.') && chartPng) {
      doc.moveDown(0.3)
      doc.image(chartPng, { fit: [500, 220] })
    }
  }
  if (sources.length) {
    doc.moveDown(0.4)
    doc.fontSize(10).text(`来源目录 ${sources.length} 条，核验状态保持 candidate，除非已完成人工签字。`)
  }
  doc.end()
  return done
}
