import { quantityToSi } from './units.js'

export const SPECIAL_GAS_COMPLIANCE_RULES = Object.freeze([
  {
    id: 'SG-R01',
    title: '气柜或阀箱局部排风可用',
    sourceRef: 'gb-50646-2020',
    sourceLocator: 'GB 50646-2020 气柜负压排风条款（待人工核对官方正版原件）',
    verificationStatus: 'candidate'
  },
  {
    id: 'SG-R02',
    title: '探测阈值不得高于可燃 25% LEL 或毒性 AEGL-2（AEGL-1 为 NR 时）',
    sourceRef: 'gb-t-50493-2019',
    sourceLocator: 'GB/T 50493-2019 一二级报警设定（待人工核对官方正版原件）',
    verificationStatus: 'candidate'
  },
  {
    id: 'SG-R03',
    title: '毒性或自燃气体应具备紧急切断',
    sourceRef: 'gb-50646-2020',
    sourceLocator: 'GB 50646-2020 紧急切断阀条款（待人工核对官方正版原件）',
    verificationStatus: 'candidate'
  },
  {
    id: 'SG-R04',
    title: '高压钢瓶供气应声明限流孔板',
    sourceRef: 'cga-g13',
    sourceLocator: 'ANSI/CGA G-13 RFO 限流要求（待人工核对授权原件）',
    verificationStatus: 'candidate'
  },
  {
    id: 'SG-R05',
    title: '表决逻辑与探测器数量一致',
    sourceRef: 'iec-61511',
    sourceLocator: 'IEC 61511-1 表决结构与诊断条款（待人工核对授权原件）',
    verificationStatus: 'candidate'
  },
  {
    id: 'SG-R06',
    title: '尾气处理效率或洗涤塔可用性已声明',
    sourceRef: 'semi-s2',
    sourceLocator: 'SEMI S2 尾气处理与排风条款（待人工核对授权原件）',
    verificationStatus: 'candidate'
  },
  {
    id: 'SG-R07',
    title: 'VMB 模板应具备隔离与泄漏探测',
    sourceRef: 'gb-50646-2020',
    sourceLocator: 'GB 50646-2020 阀箱隔离与探测条款（待人工核对官方正版原件）',
    verificationStatus: 'candidate'
  },
  {
    id: 'SG-R08',
    title: '磷烷与砷烷不得虚填 AEGL-1 数值',
    sourceRef: 'epa-aegl-tsds',
    sourceLocator: 'US EPA AEGL: Phosphine/Arsine AEGL-1 = NR',
    verificationStatus: 'candidate'
  },
  {
    id: 'SG-R09',
    title: '液化储存应走两相闪蒸释放路径',
    sourceRef: 'gb-50646-2020',
    sourceLocator: '液化特气储存与泄漏源项（待人工核对官方正版原件）',
    verificationStatus: 'candidate'
  },
  {
    id: 'SG-R10',
    title: '探测与切断应使用独立保护层，共因必须显式声明',
    sourceRef: 'isa-84',
    sourceLocator: 'ISA-84 LOPA 独立保护层原则（待人工核对授权原件）',
    verificationStatus: 'candidate'
  }
])

function finding(rule, status, detail) {
  return {
    id: rule.id,
    title: rule.title,
    status,
    detail,
    sourceRef: rule.sourceRef,
    sourceLocator: rule.sourceLocator,
    verificationStatus: rule.verificationStatus
  }
}

function lowestPositiveThreshold(material) {
  const values = (material?.properties?.thresholdReferences || [])
    .map((item) => Number(item?.valuePpm))
    .filter((value) => Number.isFinite(value) && value > 0)
  return values.length ? Math.min(...values) : null
}

function lflPpm(material) {
  const fraction = Number(material?.properties?.flammability?.lowerVolumeFraction)
  return Number.isFinite(fraction) && fraction > 0 ? fraction * 1_000_000 : null
}

function aegl1NotRecommended(material) {
  return (material?.properties?.thresholdReferences || []).some((item) => item?.notRecommended === true && /aegl-1/i.test(String(item.id || item.label || '')))
    || material?.properties?.exposure?.aegl1 === 'NR'
}

export function evaluateComplianceRules({ scenario = {}, material = {}, equipment = {}, release = {}, interlock = {} } = {}) {
  const rules = Object.fromEntries(SPECIAL_GAS_COMPLIANCE_RULES.map((rule) => [rule.id, rule]))
  const original = scenario.original || scenario
  const facility = scenario.facilityControls || original.facilityControls || {}
  const policy = scenario.interlockPolicy || original.interlockPolicy || {}
  const storage = scenario.storage || original.storage || {}
  const exhaustFlow = Number(scenario.si?.exhaustFlowM3S ?? original.environment?.exhaustFlow?.value ?? 0)
  const detectorThreshold = Number(original.interlock?.detector?.thresholdPpm)
  const shutdownAvailable = original.interlock?.shutdown?.available !== false
  const rfo = original.leak?.rfoDiameterM ?? original.rfoDiameterM
  let upstreamPressurePa = Number(scenario.si?.upstreamPressurePa || 0)
  try {
    if (original.leak?.upstreamPressure) upstreamPressurePa = quantityToSi(original.leak.upstreamPressure, 'Pa')
  } catch {
    upstreamPressurePa = Number(scenario.si?.upstreamPressurePa || 0)
  }
  const removal = Number(scenario.si?.barriers?.tailGasRemovalEfficiency ?? original.barriers?.tailGasRemovalEfficiency ?? 0)
  const lopaIpls = original.lopa?.ipls || []
  const lopaGroups = lopaIpls.map((item) => String(item?.independentGroup ?? '').trim())
  const definedGroups = lopaGroups.filter(Boolean)
  const lopaHasGroupIssue = lopaIpls.length > 0 && (definedGroups.length < lopaIpls.length || new Set(definedGroups).size < definedGroups.length)
  const voting = String(policy.voting || '1oo1')
  const detectorCount = Number(policy.detectorCount || 1)
  const expectedCount = voting === '1oo1' ? 1 : voting === '2oo3' ? 3 : 2
  const toxicOrPyrophoric = Boolean(material?.properties?.pyrophoric) || ['chlorine-v1', 'phosphine-v1', 'arsine-v1', 'ammonia-v1'].includes(material?.id)
  const storagePhase = storage.phase || material?.properties?.storagePhase
  const liquefiedStorage = storagePhase === 'liquefied' || storagePhase === 'two-phase'
  const inventedAegl1 = (material?.properties?.thresholdReferences || []).some((item) => /aegl-1/i.test(String(item.id || '')) && item.valuePpm != null && Number.isFinite(Number(item.valuePpm)))
  const detectorAvailable = original.interlock?.detector?.available !== false
  const vmbBarrierMissing = !(equipment.barrierIds || []).includes('shutdown-v1') || !(equipment.barrierIds || []).includes('detector-v1')
  const thresholdLimit = (() => {
    const flammable = lflPpm(material)
    const limits = []
    if (flammable != null) limits.push(flammable * 0.25)
    const toxicLimit = lowestPositiveThreshold(material)
    if (toxicLimit != null) limits.push(toxicLimit)
    return limits.length ? Math.min(...limits) : null
  })()

  const results = [
    finding(rules['SG-R01'], facility.exhaustAvailable === false || !(exhaustFlow > 0) ? 'fail' : 'pass', facility.exhaustAvailable === false || !(exhaustFlow > 0) ? '局部排风不可用或排风量为 0' : '局部排风可用'),
    finding(rules['SG-R02'], (() => {
      const effectiveThreshold = Number.isFinite(detectorThreshold) && detectorThreshold > 0
        ? detectorThreshold
        : Number(interlock?.thresholdPpm)
      if (!Number.isFinite(effectiveThreshold) || effectiveThreshold <= 0) return 'fail'
      if (thresholdLimit != null && effectiveThreshold > thresholdLimit * 1.0001) return 'fail'
      return 'pass'
    })(), thresholdLimit != null
      ? `探测阈值不得高于 min(25% LEL, 最低毒性基准) = ${Number(thresholdLimit.toFixed(4))} ppm（candidate）`
      : '探测阈值按 candidate 基准核对'),
    finding(rules['SG-R03'], toxicOrPyrophoric && !shutdownAvailable ? 'fail' : 'pass', shutdownAvailable ? '紧急切断可用' : '紧急切断不可用'),
    finding(rules['SG-R04'], upstreamPressurePa >= 0.5e6 && !(Number(rfo) > 0) ? 'fail' : 'pass', Number(rfo) > 0 ? '已声明限流孔板' : '未声明限流孔板'),
    finding(rules['SG-R05'], detectorCount === expectedCount ? 'pass' : 'fail', `表决 ${voting} 对应探测器数量应为 ${expectedCount}，当前 ${detectorCount}`),
    finding(rules['SG-R06'], facility.scrubberAvailable === false || removal <= 0 ? 'fail' : 'pass', removal > 0 ? '已声明尾气去除效率' : '尾气处理效率为 0 或洗涤塔不可用'),
    finding(rules['SG-R07'], equipment?.id === 'vmb-v1' && (vmbBarrierMissing || !detectorAvailable || !shutdownAvailable) ? 'fail' : 'pass', equipment?.id === 'vmb-v1'
      ? (vmbBarrierMissing
        ? 'VMB 模板缺少探测或切断屏障声明'
        : (!detectorAvailable || !shutdownAvailable ? 'VMB 当前场景探测或切断不可用' : 'VMB 探测与切断屏障可用'))
      : '非 VMB 模板，本条不适用'),
    finding(rules['SG-R08'], ['phosphine-v1', 'arsine-v1'].includes(material?.id) && inventedAegl1 ? 'fail' : 'pass', aegl1NotRecommended(material) ? 'AEGL-1 保持 NR' : '本物质未声明 AEGL-1 NR'),
    finding(rules['SG-R09'], liquefiedStorage && release?.mode !== 'two-phase' ? 'fail' : 'pass', release?.mode === 'two-phase' ? '液化路径已启用两相闪蒸' : (liquefiedStorage ? '液化储存应按两相闪蒸计算' : '气相储存按气相释放计算')),
    finding(rules['SG-R10'], lopaHasGroupIssue && original.lopa?.commonCause !== true ? 'fail' : 'pass', lopaHasGroupIssue ? '保护层存在共用或缺失的独立分组（共因未显式声明）' : '独立保护层分组可接受或已声明共因')
  ]

  return {
    status: results.some((item) => item.status === 'fail') ? 'fail' : 'pass',
    verificationStatus: 'candidate',
    rules: results,
    limitations: ['规则条文尚未完成人工原件签字，结果保持 candidate，不得作为正式发布依据']
  }
}
