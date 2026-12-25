const SUPPORTED_GUIDEWORDS = Object.freeze(['none', 'more', 'less', 'reverse', 'as-well-as', 'part-of', 'other-than'])

function resolveRuleSource(rule, scenarioEvidence) {
  if (scenarioEvidence.length > 0 && scenarioEvidence[0]?.sourceRef && scenarioEvidence[0]?.sourceLocator) {
    return scenarioEvidence[0]
  }
  if (rule?.sourceRef && rule?.sourceLocator) {
    return {
      id: rule.evidenceRefs?.[0] || rule.sourceRef,
      sourceRef: rule.sourceRef,
      sourceLocator: rule.sourceLocator
    }
  }
  if (scenarioEvidence.length > 0) return scenarioEvidence[0]
  return null
}

export function buildHazop({ equipment = {}, scenario = {}, guidewords = SUPPORTED_GUIDEWORDS } = {}) {
  const rules = equipment.hazopRules || []
  const evidence = scenario.evidence || []
  const deviations = []
  for (const rule of rules) {
    const source = resolveRuleSource(rule, evidence)
    if (!source || !source.sourceRef || !source.sourceLocator) continue
    for (const guideword of rule.guidewords || []) {
      if (!SUPPORTED_GUIDEWORDS.includes(guideword) || !guidewords.includes(guideword)) continue
      const refs = Array.isArray(rule.evidenceRefs) && rule.evidenceRefs.length > 0
        ? [...new Set([source.id || source.sourceRef, ...rule.evidenceRefs])]
        : [source.id || source.sourceRef]
      deviations.push({
        id: `${rule.parameter}-${guideword}`,
        parameter: rule.parameter,
        guideword,
        deviation: `${guideword} ${rule.parameter}`,
        causes: rule.causes || ['场景偏差'],
        consequences: rule.consequences || ['需要进一步分析'],
        safeguards: rule.safeguards || equipment.barrierIds || [],
        sourceRef: source.sourceRef,
        sourceLocator: source.sourceLocator,
        evidenceRefs: refs
      })
    }
  }
  return { status: 'complete', deviations, supportedGuidewords: SUPPORTED_GUIDEWORDS, limitations: ['仅在目录规则和溯源证据同时存在时生成偏差'] }
}
