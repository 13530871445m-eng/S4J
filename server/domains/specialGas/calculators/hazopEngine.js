const SUPPORTED_GUIDEWORDS = Object.freeze(['none', 'more', 'less', 'reverse', 'as-well-as', 'part-of', 'other-than'])

export function buildHazop({ equipment = {}, scenario = {}, guidewords = SUPPORTED_GUIDEWORDS } = {}) {
  const rules = equipment.hazopRules || []
  const evidence = scenario.evidence || []
  const deviations = []
  for (const rule of rules) {
    for (const guideword of rule.guidewords || []) {
      if (!SUPPORTED_GUIDEWORDS.includes(guideword) || !guidewords.includes(guideword) || evidence.length === 0) continue
      const source = evidence[0]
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
        evidenceRefs: [source.id || source.sourceRef]
      })
    }
  }
  return { status: 'complete', deviations, supportedGuidewords: SUPPORTED_GUIDEWORDS, limitations: ['仅在目录规则和场景证据同时存在时生成偏差'] }
}

