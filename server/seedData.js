/**
 * server/seedData.js - parse accident data from Excel source files.
 * Based on the frontend Excel parsing and AcciMap auto-mapping logic.
 * Adapted for synchronous backend use. */
import XLSX from 'xlsx'
import { normalizeText, toSafeNumber, parseEconomicLoss } from '../shared/utils/dataFormat.js'
import { SECONDARY_CAUSES } from '../shared/config/accimapLevels.js'

const normalizeCompactText = (value) => normalizeText(value).replace(/\s+/g, '')

// formatDate: "2024.03.15"
const padDatePart = (v) => String(v ?? '').padStart(2, '0')
const formatDate = (year, month, day) =>
  `${String(year).padStart(4, '0')}.${padDatePart(month)}.${padDatePart(day)}`

// normalizeField: trim + 过滤掉标题级别的重复文字
const normalizeField = (value) => {
  const text = normalizeText(value)
  if (!text) return ''
  // 过滤掉全行都是标题关键词的情况（比如表头误入数据行）
  if (/^(事故|时间|涉事|省份|类型|等级|死亡|受伤|经济|单元|工艺|运营|行业|原因|网址|风险|措施|责任人|年|月|日)+$/.test(text)) {
    return ''
  }
  return text
}

/**
 * Auto-map AcciMap secondary causes from direct/indirect cause text.
 */
const autoMapAcciCauses = (item) => {
  const direct = normalizeCompactText(item.直接原因 || '')
  const indirect = normalizeCompactText(item.间接原因 || '')
  const device = normalizeCompactText(item.工艺设备 || '')
  const all = [direct, indirect].filter(Boolean).join(' ')
  const causes = []

  // Level 1: equipment and environment (causes 27-30)
  if (/物料|材料|原料|介质|泄漏|腐蚀/.test(direct)) causes.push(27)
  if (/设备故障|失效|损坏/.test(device)) causes.push(29)
  if (/安全装置|防护|报警|联锁/.test(device)) causes.push(28)
  if (/设计缺陷|工艺缺陷|本质安全/.test(device)) causes.push(30)

  // Level 2: accident progression and personnel activity (causes 23-26)
  if (/违规|违章/.test(direct)) causes.push(24)
  if (/操作不当|误操作|失误/.test(direct)) causes.push(26)
  if (/应急|救援|响应/.test(all)) causes.push(23)
  if (/标准|规程|规范/.test(all)) causes.push(25)

  // Level 3: 技术与运营管理 (causes 18-22)
  if (/决策|协调|沟通/.test(indirect)) causes.push(18)
  if (/评估|辨识|认识不足/.test(indirect)) causes.push(19)
  if (/培训不足|专业能力|能力不足/.test(indirect)) causes.push(21)
  if (/培训体系|文化发展/.test(indirect)) causes.push(20)
  if (/系统安全|监管失灵|系统管理/.test(indirect)) causes.push(22)

  // Level 4: 企业管理 (causes 11-17)
  if (/安全责任|管理落实|管理不力|管理缺陷/.test(indirect)) causes.push(11)
  if (/监督|检查|排查/.test(indirect)) causes.push(13)
  if (/制度|体系|文化/.test(indirect)) causes.push(17)
  if (/管理体系|安全意识/.test(indirect)) causes.push(12)
  if (/违规行为|监督松懈/.test(indirect)) causes.push(14)
  if (/防护不足|合规性/.test(indirect)) causes.push(16)
  if (/隐患|整改/.test(indirect)) causes.push(9)

  // Level 5: regulators and cross-organizational coordination (causes 7-10)
  if (/危险源|风险评估/.test(indirect)) causes.push(8)
  if (/综合监管|监督不力/.test(indirect)) causes.push(7)
  if (/法律|法规/.test(indirect)) causes.push(10)

  // Level 6: policy and preparedness (causes 1-6)
  if (/政策|属地管理|政府/.test(indirect)) causes.push(1)
  if (/监管漏洞|管理漏洞/.test(indirect)) causes.push(2)
  if (/整改执行|指导不足/.test(indirect)) causes.push(3)
  if (/安全检查|执法不力/.test(indirect)) causes.push(4)
  if (/问责|监督缺位/.test(indirect)) causes.push(5)
  if (/法律执行|监管不到位/.test(indirect)) causes.push(6)

  // Fallback: training / education / awareness -> cause 15
  if (/培训|教育|意识/.test(indirect)) causes.push(15)

  return [...new Set(causes)]
}

/**
 * parseSeedExcel(excelPath) -> accident[]
 *
 * Detect the best sheet/header and return parsed accident objects. */
export function parseSeedExcel(excelPath) {
  const workbook = XLSX.readFile(excelPath)

  // Pick the most likely data sheet
  let bestSheetName = workbook.SheetNames[0]
  let bestScore = -1

  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name]
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })
    let dataRowCount = 0
    let hasHeader = false

    for (let i = 0; i < Math.min(rows.length, 5); i++) {
      const r = rows[i]
      if (!r) continue
      for (let j = 0; j < Math.min(r.length, 5); j++) {
        const cell = String(r[j] || '').trim()
        if (cell === '时' || cell === '时间' || cell.includes('事故')) {
          hasHeader = true
        }
      }
    }

    for (let i = 3; i < rows.length; i++) {
      const r = rows[i]
      if (!r) continue
      const val = String(r[0] || '').trim()
      if (/^\d{4}$/.test(val)) dataRowCount++
    }

    let score = dataRowCount
    if (hasHeader) score += 100
    if (rows.length > 0 && rows[0] && rows[0].length < 20) score -= 50

    if (score > bestScore) {
      bestScore = score
      bestSheetName = name
    }
  }

  const sheetName = bestSheetName
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '' })

  // ── 检测表头行 ──
  let dataStartIndex = 0
  let headerRow = null

  for (let i = 0; i < Math.min(rows.length, 5); i++) {
    const r = rows[i]
    if (!r) continue
    const joined = r.slice(0, 8).map(c => String(c || '').trim()).filter(Boolean).join('')
    if (/时|事故|年|月|日/.test(joined)) {
      if (headerRow === null) {
        headerRow = r
      } else {
        dataStartIndex = i
        break
      }
    }
  }

  const headerNames = (headerRow || []).map(h => normalizeText(h))

  // Build the column mapping (mirrors frontend visData.js)
  const colMap = {
    year: 0, month: 1, day: 2,
    accidentName: 3, involvedUnit: 4, province: 5,
    accidentType: 6, chemProcess: 18, isHazardous: 9,
    accidentLevel: 10, deaths: 11, injuries: 12,
    economicLoss: 13, unitOperation: -1, processEquip: 15,
    processOperation: 16, operationStage: 17, industry: 8,
    directCause: 19, indirectCause: 20, url: 21,
    riskPointCode: -1, riskPointType: -1,
    operationCategory: -1, workshop: -1, team: -1,
    possibilityL: -1, exposureE: -1, consequenceC: -1,
    engineeringMeasure: -1, managementMeasure: -1,
    trainingMeasure: -1, protectionMeasure: -1,
    emergencyMeasure: -1, workshopResponsible: -1,
    teamResponsible: -1
  }

  headerNames.forEach((name, idx) => {
    if (name === '年') colMap.year = idx
    else if (name === '月') colMap.month = idx
    else if (name === '日') colMap.day = idx
    else if (name.includes('事故简述') || name.includes('事故名称') || name.includes('事故概述')) colMap.accidentName = idx
    else if (name.includes('涉事单位') || name.includes('事故单位')) colMap.involvedUnit = idx
    else if (name.includes('省份') || name.includes('省')) colMap.province = idx
    else if (name.includes('事故类型')) colMap.accidentType = idx
    else if (name.includes('化工工艺')) colMap.chemProcess = idx
    else if (name.includes('危险化学品')) colMap.isHazardous = idx
    else if (name.includes('事故等级')) colMap.accidentLevel = idx
    else if (name.includes('死亡人数')) colMap.deaths = idx
    else if (name.includes('受伤人数')) colMap.injuries = idx
    else if (name.includes('经济损失') || name.includes('直接经济损失')) colMap.economicLoss = idx
    else if (name.includes('工艺设备')) colMap.processEquip = idx
    else if (name.includes('事故装置') && !name.includes('事故装置类型')) colMap.processEquip = idx
    else if (name.includes('单元操作') || name.includes('单元工序') || name.includes('操作单元')) colMap.unitOperation = idx
    else if (name.includes('工艺操作')) colMap.processOperation = idx
    else if (name.includes('运营阶段')) colMap.operationStage = idx
    else if (name.includes('行业')) colMap.industry = idx
    else if (name.includes('直接原因')) colMap.directCause = idx
    else if (name.includes('间接原因') || name.includes('根本原因')) colMap.indirectCause = idx
    else if (name.includes('网址') || name.includes('地址') || name.includes('链接')) colMap.url = idx
    else if (name.includes('风险点编码')) colMap.riskPointCode = idx
    else if (name.includes('风险点类型')) colMap.riskPointType = idx
    else if (name.includes('作业活动分类')) colMap.operationCategory = idx
    else if (name.includes('所在车间')) colMap.workshop = idx
    else if (name.includes('所在班组')) colMap.team = idx
    else if (name.includes('事故发生可能性L') || name.includes('可能性L') || name.includes('L值')) colMap.possibilityL = idx
    else if (name.includes('暴露频率E') || name.includes('频率E') || name.includes('E值')) colMap.exposureE = idx
    else if (name.includes('后果严重性C') || name.includes('严重性C') || name.includes('C值')) colMap.consequenceC = idx
    else if (name.includes('工程技术措施')) colMap.engineeringMeasure = idx
    else if (name.includes('管理措施')) colMap.managementMeasure = idx
    else if (name.includes('培训教育措施')) colMap.trainingMeasure = idx
    else if (name.includes('个体防护措施')) colMap.protectionMeasure = idx
    else if (name.includes('应急处置措施')) colMap.emergencyMeasure = idx
    else if (name.includes('车间级责任人')) colMap.workshopResponsible = idx
    else if (name.includes('班组级责任人')) colMap.teamResponsible = idx
  })

  // Detect AcciMap secondary-cause columns
  const accimapColMap = {}
  headerNames.forEach((name, idx) => {
    SECONDARY_CAUSES.forEach(cause => {
      if (name.includes(cause.label)) accimapColMap[cause.num] = idx
    })
  })
  const hasAccimapColumns = Object.keys(accimapColMap).length > 0

  // Locate the first data row
  const findDataStart = (fromIndex) => {
    const yearCol = (colMap && Number.isInteger(colMap.year) && colMap.year >= 0) ? colMap.year : 0
    let probe = fromIndex
    while (probe < rows.length) {
      const row = rows[probe]
      if (row && yearCol < row.length) {
        const val = String(row[yearCol] || '').trim()
        if (/^\d{4}$/.test(val)) break
      }
      probe++
    }
    return probe
  }
  if (!headerRow) {
    dataStartIndex = findDataStart(0)
  } else {
    dataStartIndex = findDataStart(rows.indexOf(headerRow) + 1)
  }

  // Parse rows
  const dataRows = rows
    .slice(dataStartIndex)
    .filter((row) => row && row[0] && String(row[0]).trim() !== '')

  const results = []
  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i]
    const year = normalizeText(row[colMap.year])
    const month = normalizeText(row[colMap.month])
    const day = normalizeText(row[colMap.day])
    const get = (c) => (c >= 0 && c < row.length) ? row[c] : undefined

    results.push({
      id: i + 1,
      时间: formatDate(year, month, day),
      年: year,
      月: month,
      日: day,
      事故名称: normalizeField(get(colMap.accidentName)),
      涉事单位: normalizeField(get(colMap.involvedUnit)),
      省份: normalizeField(get(colMap.province)),
      事故类型: normalizeField(get(colMap.accidentType)),
      化工工艺: normalizeField(get(colMap.chemProcess)),
      是否为危险化学品: normalizeField(get(colMap.isHazardous)),
      事故等级: normalizeField(get(colMap.accidentLevel)),
      死亡人数: toSafeNumber(get(colMap.deaths)),
      受伤人数: toSafeNumber(get(colMap.injuries)),
      经济损失: normalizeField(get(colMap.economicLoss)),
      单元操作: normalizeField(get(colMap.unitOperation)),
      工艺设备: normalizeField(get(colMap.processEquip)),
      工艺操作: normalizeField(get(colMap.processOperation)),
      运营阶段: normalizeField(get(colMap.operationStage)),
      行业: normalizeField(get(colMap.industry)),
      直接原因: normalizeField(get(colMap.directCause)),
      间接原因: normalizeField(get(colMap.indirectCause)),
      网址: normalizeField(get(colMap.url)),
      风险点编码: normalizeText(get(colMap.riskPointCode)) || '',
      风险点类型: normalizeText(get(colMap.riskPointType)) || '设备设施',
      作业活动分类: normalizeText(get(colMap.operationCategory)) || '常规作业',
      所在车间: normalizeText(get(colMap.workshop)) || '',
      所在班组: normalizeText(get(colMap.team)) || '',
      事故发生可能性L: toSafeNumber(get(colMap.possibilityL)) || 0,
      暴露频率E: toSafeNumber(get(colMap.exposureE)) || 0,
      后果严重性C: toSafeNumber(get(colMap.consequenceC)) || 0,
      工程技术措施: normalizeText(get(colMap.engineeringMeasure)) || '',
      管理措施: normalizeText(get(colMap.managementMeasure)) || '',
      培训教育措施: normalizeText(get(colMap.trainingMeasure)) || '',
      个体防护措施: normalizeText(get(colMap.protectionMeasure)) || '',
      应急处置措施: normalizeText(get(colMap.emergencyMeasure)) || '',
      车间级责任人: normalizeText(get(colMap.workshopResponsible)) || '',
      班组级责任人: normalizeText(get(colMap.teamResponsible)) || '',
      accimapCauses: (() => {
        if (hasAccimapColumns) {
          return SECONDARY_CAUSES
            .filter(c => {
              const val = normalizeText(get(accimapColMap[c.num]))
              return val === '是' || val === 'Y' || val === 'y'
            })
            .map(c => c.num)
        }
        return autoMapAcciCauses({
          直接原因: normalizeField(get(colMap.directCause)),
          间接原因: normalizeField(get(colMap.indirectCause)),
          工艺设备: normalizeField(get(colMap.processEquip))
        })
      })()
    })
  }

  return results
}
