import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { countAccimapLayers } from '../shared/services/accimapCoverage.js'
import { isHeuristicBackfillRecord } from '../shared/services/heuristicBackfill.js'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_LIMIT = 25

function extractAccidentItems(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.items)) return payload.items
  return []
}

function text(value) {
  return String(value ?? '').trim()
}

function sourceKind(url) {
  return /\.pdf(?:$|\?)/i.test(url) ? 'pdf' : 'url'
}

function emptyLabels() {
  return {
    accimapCauses: [],
    间接原因: '',
    所在车间: '',
    所在班组: '',
    事故发生可能性L: null,
    暴露频率E: null,
    后果严重性C: null,
    工程技术措施: '',
    管理措施: '',
    培训教育措施: '',
    个体防护措施: '',
    应急处置措施: '',
    车间级责任人: '',
    班组级责任人: '',
    measures: [],
    reviewer: '',
    reviewedAt: '',
    sourceExcerpt: '',
    notes: ''
  }
}

export function buildGoldCaseQueue(accidents = [], { limit = DEFAULT_LIMIT } = {}) {
  const candidates = (Array.isArray(accidents) ? accidents : [])
    .filter((item) => !isHeuristicBackfillRecord(item))
    .map((item) => {
      const sourceUrl = text(item?.['网址'])
      return {
        id: String(item?.id ?? ''),
        accidentName: text(item?.['事故名称']) || '未命名事故',
        accidentType: text(item?.['事故类型']) || '未分类',
        sourceUrl,
        sourceKind: sourceUrl ? sourceKind(sourceUrl) : '',
        layerCount: countAccimapLayers(item),
        missingIndirect: !text(item?.['间接原因']),
        currentArchive: {
          间接原因: text(item?.['间接原因']),
          accimapCauses: Array.isArray(item?.accimapCauses) ? [...item.accimapCauses] : [],
          所在车间: text(item?.['所在车间']),
          事故发生可能性L: item?.['事故发生可能性L'] ?? '',
          暴露频率E: item?.['暴露频率E'] ?? '',
          后果严重性C: item?.['后果严重性C'] ?? ''
        }
      }
    })
    .filter((item) => item.id && item.sourceUrl)

  candidates.sort((left, right) => {
    const leftPdf = left.sourceKind === 'pdf' ? 0 : 1
    const rightPdf = right.sourceKind === 'pdf' ? 0 : 1
    if (leftPdf !== rightPdf) return leftPdf - rightPdf
    const leftNeed = (left.layerCount < 4 ? 0 : 1) + (left.missingIndirect ? 0 : 1)
    const rightNeed = (right.layerCount < 4 ? 0 : 1) + (right.missingIndirect ? 0 : 1)
    if (leftNeed !== rightNeed) return leftNeed - rightNeed
    return left.id.localeCompare(right.id, 'zh-CN', { numeric: true })
  })

  const selected = candidates.slice(0, Math.max(20, Math.min(30, Number(limit) || DEFAULT_LIMIT)))
  return {
    generatedAt: new Date().toISOString(),
    source: 'server/workspace/accidents.json',
    authoritative: true,
    labelingStatus: 'unlabeled',
    instruction: '只根据原始报告填写 labels。原文没有的字段保持空白，不要补写 AcciMap 编码、措施、LEC、车间或间接原因。public/data 启发式回填不是标注依据。',
    targetCount: selected.length,
    candidateCount: candidates.length,
    items: selected.map((item) => ({
      ...item,
      labels: emptyLabels(),
      checklist: [
        '打开原始网址或 PDF，确认与事故名称对应',
        '只摘录原文出现的间接原因、车间、措施和责任人',
        'AcciMap 编码必须能在原文中找到对应证据',
        'LEC 仅在原文或可靠调查材料给出依据时填写',
        '无法核对原文时保持未标注，不要推测'
      ]
    }))
  }
}

export function writeGoldCaseQueue({
  snapshotPath = path.join(projectRoot, 'server', 'workspace', 'accidents.json'),
  outputPath = path.join(projectRoot, 'server', 'workspace', 'gold-case-queue.json'),
  limit = DEFAULT_LIMIT
} = {}) {
  if (!existsSync(snapshotPath)) {
    throw new Error(`Official snapshot not found: ${snapshotPath}`)
  }
  const items = extractAccidentItems(JSON.parse(readFileSync(snapshotPath, 'utf8')))
  const queue = buildGoldCaseQueue(items, { limit })
  mkdirSync(path.dirname(outputPath), { recursive: true })
  writeFileSync(outputPath, `${JSON.stringify(queue, null, 2)}\n`, 'utf8')
  return { outputPath, targetCount: queue.targetCount, candidateCount: queue.candidateCount }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const result = writeGoldCaseQueue()
  console.log(JSON.stringify({
    ...result,
    outputPath: path.relative(projectRoot, result.outputPath)
  }, null, 2))
  console.log('Gold-case labels were left empty. Review original reports before filling any field.')
}
