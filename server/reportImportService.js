import { createHash } from 'node:crypto'

import { SECONDARY_CAUSES } from '../shared/config/accimapLevels.js'
import { normalizeText } from '../shared/utils/dataFormat.js'

const PROVINCE_PATTERNS = [
  '北京市', '天津市', '上海市', '重庆市',
  '河北省', '山西省', '辽宁省', '吉林省', '黑龙江省',
  '江苏省', '浙江省', '安徽省', '福建省', '江西省', '山东省',
  '河南省', '湖北省', '湖南省', '广东省', '海南省', '四川省',
  '贵州省', '云南省', '陕西省', '甘肃省', '青海省', '台湾省',
  '内蒙古自治区', '广西壮族自治区', '西藏自治区', '宁夏回族自治区', '新疆维吾尔自治区',
  '香港特别行政区', '澳门特别行政区'
]

const ACCIDENT_TYPE_PATTERNS = [
  { type: '爆炸', regex: /爆炸|爆燃/ },
  { type: '火灾', regex: /火灾|起火|燃烧/ },
  { type: '泄漏', regex: /泄漏|泄露|跑料/ },
  { type: '中毒', regex: /中毒|窒息/ }
]

const FIELD_ALIASES = [
  { key: '直接原因', aliases: ['直接原因', '原因一', '事故直接原因'] },
  { key: '间接原因', aliases: ['间接原因', '根本原因', '管理原因', '事故间接原因'] },
  { key: '工艺设备', aliases: ['涉及设备', '工艺设备', '涉事设备', '设备设施'] },
  { key: '工程技术措施', aliases: ['工程技术措施', '工程措施'] },
  { key: '管理措施', aliases: ['管理措施'] },
  { key: '培训教育措施', aliases: ['培训教育措施', '培训措施'] },
  { key: '应急处置措施', aliases: ['应急处置措施', '应急措施'] },
  { key: '所在车间', aliases: ['所在车间', '涉事车间', '车间'] },
  { key: '单元操作', aliases: ['单元操作'] },
  { key: '工艺操作', aliases: ['工艺操作'] },
  { key: '运营阶段', aliases: ['运营阶段', '作业阶段'] },
  { key: '化工工艺', aliases: ['化工工艺', '工艺类型'] }
]

const CAUSE_RULES = [
  { num: 29, source: 'direct', regex: /设备故障|设备失效|装置故障|阀门失灵|联锁失效/ },
  { num: 30, source: 'direct', regex: /超温|超压|反应失控|工艺缺陷|设计缺陷/ },
  { num: 27, source: 'direct', regex: /泄漏|泄露|跑料|物料失控/ },
  { num: 24, source: 'direct', regex: /违规操作|违章操作|违章作业/ },
  { num: 26, source: 'direct', regex: /操作不当|误操作|处置不当/ },
  { num: 25, source: 'direct', regex: /规程缺失|标准缺失|未按规程/ },
  { num: 11, source: 'indirect', regex: /安全管理制度不完善|管理不到位|责任落实不到位/ },
  { num: 13, source: 'indirect', regex: /隐患排查不到位|缺乏定期检维修|巡检不到位/ },
  { num: 15, source: 'indirect', regex: /培训不足|培训不到位|应急管理缺陷/ },
  { num: 17, source: 'indirect', regex: /安全文化薄弱|管理体系不健全/ },
  { num: 18, source: 'indirect', regex: /协调失误|决策失误|组织失效/ },
  { num: 19, source: 'indirect', regex: /风险辨识不足|风险控制不足|监督不到位/ },
  { num: 21, source: 'indirect', regex: /专业能力不足|应急准备不足|处置能力不足/ }
]

const CAUSE_MAP = new Map(SECONDARY_CAUSES.map((item) => [item.num, item]))

function normalizeLineBreaks(text = '') {
  return String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

function compactText(text = '') {
  return normalizeText(text).replace(/\s+/g, ' ')
}

function buildDeterministicId(seed = '') {
  const hash = createHash('sha1').update(seed).digest('hex')
  return Number.parseInt(hash.slice(0, 12), 16)
}

function extractDateParts(text = '') {
  const cn = text.match(/(20\d{2})年(\d{1,2})月(\d{1,2})日/)
  if (cn) {
    return { year: cn[1], month: cn[2], day: cn[3] }
  }
  const dash = text.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (dash) {
    return { year: dash[1], month: dash[2], day: dash[3] }
  }
  return { year: '', month: '', day: '' }
}

function formatDate({ year = '', month = '', day = '' } = {}) {
  if (!year || !month || !day) return ''
  return `${year}.${String(month).padStart(2, '0')}.${String(day).padStart(2, '0')}`
}

function extractProvince(text = '') {
  return PROVINCE_PATTERNS.find((item) => text.includes(item)) || ''
}

function extractUnit(text = '') {
  const match = text.match(/([\u4e00-\u9fa5A-Za-z0-9（）()\-]+?(?:公司|工厂|厂|企业|中心|项目部))/)
  return compactText(match?.[1] || '')
}

function extractAccidentType(text = '') {
  const found = ACCIDENT_TYPE_PATTERNS.find((item) => item.regex.test(text))
  return found?.type || '其他'
}

function extractCount(text = '', label = '') {
  const regex = new RegExp(`${label}[：:\\s]*([0-9]+)`)
  const explicit = text.match(regex)
  if (explicit) return Number(explicit[1])
  if (label === '死亡') {
    const fallback = text.match(/造成([0-9]+)人死亡/)
    if (fallback) return Number(fallback[1])
  }
  if (label === '受伤') {
    const fallback = text.match(/([0-9]+)人受伤/)
    if (fallback) return Number(fallback[1])
  }
  return 0
}

function extractEconomicLoss(text = '') {
  const match = text.match(/(?:经济损失|直接经济损失)[^\d]{0,8}约?([0-9]+(?:\.[0-9]+)?)\s*(亿元|万元|元)/)
  if (!match) return ''
  const value = Number(match[1])
  if (!Number.isFinite(value)) return ''
  if (match[2] === '亿元') return String(value * 10000)
  if (match[2] === '元') return String(Number((value / 10000).toFixed(4)))
  return String(value)
}

function escapeRegExp(text = '') {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function extractLabeledField(text = '', aliases = []) {
  for (const alias of aliases) {
    const regex = new RegExp(`${escapeRegExp(alias)}[：: ]*([^\\n]+)`)
    const match = text.match(regex)
    if (match?.[1]) {
      return compactText(match[1])
    }
  }
  return ''
}

function extractFields(text = '') {
  const out = {}
  FIELD_ALIASES.forEach(({ key, aliases }) => {
    out[key] = extractLabeledField(text, aliases)
  })
  return out
}

function inferIndustry(unit = '', reportText = '') {
  const combined = `${unit} ${reportText}`
  if (/精细化工/.test(combined)) return '精细化工'
  if (/石化|石油化工/.test(combined)) return '石油化工'
  if (/化工/.test(combined)) return '化工'
  return ''
}

function buildCauseRecords({ directCause = '', indirectCause = '' } = {}) {
  const records = new Map()

  CAUSE_RULES.forEach((rule) => {
    const targetText = rule.source === 'direct' ? directCause : indirectCause
    if (!targetText || !rule.regex.test(targetText)) return
    const cause = CAUSE_MAP.get(rule.num)
    if (!cause) return
    records.set(rule.num, {
      num: cause.num,
      levelId: cause.levelId,
      label: cause.label,
      source: 'report-import',
      confidence: rule.source === 'direct' ? 0.88 : 0.82,
      reason: rule.source === 'direct' ? 'matched-direct-cause' : 'matched-indirect-cause'
    })
  })

  return [...records.values()].sort((a, b) => b.levelId - a.levelId || a.num - b.num)
}

function buildAccidentName({ reportText = '', involvedUnit = '', accidentType = '', dateText = '' } = {}) {
  const firstSentence = normalizeLineBreaks(reportText).split('\n').map((line) => compactText(line)).find(Boolean) || ''
  if (firstSentence.includes('事故')) {
    return firstSentence.slice(0, 80)
  }
  return compactText([dateText, involvedUnit, accidentType ? `${accidentType}事故` : '事故报告'].filter(Boolean).join(' '))
}

function normalizeAiResult(base = {}, aiResult = {}) {
  if (!aiResult || typeof aiResult !== 'object') return base
  const merged = { ...base }
  const assignText = (targetKey, candidateKeys = []) => {
    const value = candidateKeys.map((key) => aiResult[key]).find((item) => normalizeText(item))
    if (normalizeText(value)) merged[targetKey] = compactText(value)
  }

  assignText('事故名称', ['事故名称', 'accidentName', 'name'])
  assignText('涉及单位', ['涉及单位', 'involvedUnit', 'company'])
  assignText('省份', ['省份', 'province'])
  assignText('事故类型', ['事故类型', 'accidentType'])
  assignText('工艺设备', ['工艺设备', 'processEquip', 'device'])
  assignText('直接原因', ['直接原因', 'directCause'])
  assignText('间接原因', ['间接原因', 'indirectCause'])
  assignText('工程技术措施', ['工程技术措施', 'engineeringMeasure'])
  assignText('管理措施', ['管理措施', 'managementMeasure'])
  assignText('培训教育措施', ['培训教育措施', 'trainingMeasure'])
  assignText('应急处置措施', ['应急处置措施', 'emergencyMeasure'])
  assignText('所在车间', ['所在车间', 'workshop'])
  assignText('运营阶段', ['运营阶段', 'operationStage'])
  assignText('化工工艺', ['化工工艺', 'chemProcess'])
  assignText('单元操作', ['单元操作', 'unitOperation'])
  assignText('工艺操作', ['工艺操作', 'processOperation'])

  if (Number.isFinite(Number(aiResult.死亡人数 ?? aiResult.deaths))) merged.死亡人数 = Number(aiResult.死亡人数 ?? aiResult.deaths)
  if (Number.isFinite(Number(aiResult.受伤人数 ?? aiResult.injuries))) merged.受伤人数 = Number(aiResult.受伤人数 ?? aiResult.injuries)
  if (normalizeText(aiResult.经济损失 ?? aiResult.economicLoss)) merged.经济损失 = String(aiResult.经济损失 ?? aiResult.economicLoss)

  return merged
}

export function buildAccidentFromReportText({ text = '', fileName = '', aiResult = null } = {}) {
  const normalizedText = normalizeLineBreaks(text)
  const extracted = extractFields(normalizedText)
  const dateParts = extractDateParts(normalizedText)
  const 省份 = extractProvince(normalizedText)
  const 涉及单位 = extracted['涉及单位'] || extractUnit(normalizedText)
  const 事故类型 = extracted['事故类型'] || extractAccidentType(normalizedText)
  const 直接原因 = extracted['直接原因']
  const 间接原因 = extracted['间接原因']
  const 工艺设备 = extracted['工艺设备']
  const 事故名称 = buildAccidentName({
    reportText: normalizedText,
    involvedUnit: 涉及单位,
    accidentType: 事故类型,
    dateText: formatDate(dateParts)
  })

  const base = {
    id: buildDeterministicId(`${fileName}\n${normalizedText.slice(0, 400)}`),
    时间: formatDate(dateParts),
    年: dateParts.year,
    月: dateParts.month,
    日: dateParts.day,
    事故名称,
    涉及单位,
    省份,
    事故类型,
    化工工艺: extracted['化工工艺'],
    是否为危险化学品: /危险化学品|危化品/.test(normalizedText) ? '是' : '',
    事故等级: '',
    死亡人数: extractCount(normalizedText, '死亡'),
    受伤人数: extractCount(normalizedText, '受伤'),
    经济损失: extractEconomicLoss(normalizedText),
    单元操作: extracted['单元操作'],
    工艺设备,
    工艺操作: extracted['工艺操作'],
    运营阶段: extracted['运营阶段'],
    行业: inferIndustry(涉及单位, normalizedText),
    直接原因,
    间接原因,
    网址: fileName,
    风险点编码: '',
    风险点类型: 工艺设备 ? '设备设施' : '作业活动',
    作业活动分类: extracted['运营阶段'] || extracted['工艺操作'] || '',
    所在车间: extracted['所在车间'],
    所在班组: '',
    事故发生可能性L: 0,
    暴露频率E: 0,
    后果严重性C: 0,
    工程技术措施: extracted['工程技术措施'],
    管理措施: extracted['管理措施'],
    培训教育措施: extracted['培训教育措施'],
    个体防护措施: '',
    应急处置措施: extracted['应急处置措施'],
    车间级责任人: '',
    班组级责任人: '',
    url: fileName,
    engineeringMeasure: extracted['工程技术措施'],
    managementMeasure: extracted['管理措施'],
    trainingMeasure: extracted['培训教育措施'],
    emergencyMeasure: extracted['应急处置措施']
  }

  const merged = normalizeAiResult(base, aiResult)
  const accimapCauseRecords = buildCauseRecords({
    directCause: merged['直接原因'] || '',
    indirectCause: merged['间接原因'] || ''
  })

  return {
    ...merged,
    accimapCauseRecords,
    accimapCauses: accimapCauseRecords.map((item) => item.num),
    reportText: normalizedText
  }
}
