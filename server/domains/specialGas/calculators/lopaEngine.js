export function evaluateLopa({ initiatingFrequencyPerYear, modifiers = [], ipls = [] } = {}) {
  if (
    initiatingFrequencyPerYear === undefined
    || initiatingFrequencyPerYear === null
    || initiatingFrequencyPerYear === ''
    || !Number.isFinite(Number(initiatingFrequencyPerYear))
  ) {
    return {
      status: 'data-insufficient',
      mitigatedFrequencyPerYear: null,
      ipls: [],
      independenceViolations: [],
      limitations: ['缺少有效的启动事件频率，未执行 LOPA 风险折减计算']
    }
  }
  const initiating = Number(initiatingFrequencyPerYear)
  if (initiating < 0) throw new Error('启动事件频率不能为负')

  const independenceViolations = []
  const groupLayers = new Map()
  const normalizedIpls = ipls.map((layer) => ({ ...layer }))

  for (let index = 0; index < normalizedIpls.length; index += 1) {
    const layer = normalizedIpls[index]
    const pfd = Number(layer.pfd)
    if (!Number.isFinite(pfd) || pfd <= 0 || pfd > 1) {
      throw new Error('保护层 PFD 必须位于 (0,1]')
    }
    const layerId = String(layer.id || `ipl-${index + 1}`)
    const group = String(layer.independentGroup ?? '').trim()
    if (!group) {
      independenceViolations.push({
        group: null,
        layerIds: [layerId],
        reason: 'missing-independent-group'
      })
      continue
    }
    if (!groupLayers.has(group)) groupLayers.set(group, [])
    groupLayers.get(group).push(layerId)
  }

  for (const [group, layerIds] of groupLayers.entries()) {
    if (layerIds.length > 1) {
      independenceViolations.push({
        group,
        layerIds,
        reason: 'duplicate-independent-group'
      })
    }
  }

  const modified = modifiers.reduce((value, factor) => value * Number(factor), initiating)
  if (independenceViolations.length > 0) {
    return {
      status: 'invalid-independence',
      initiatingFrequencyPerYear: initiating,
      modifiedFrequencyPerYear: modified,
      mitigatedFrequencyPerYear: null,
      modifiers: [...modifiers],
      ipls: normalizedIpls,
      independenceViolations,
      limitations: ['检测到不独立保护层（存在共享独立分组或缺失独立分组声明），拒绝连乘 PFD 折减风险']
    }
  }

  const mitigated = normalizedIpls.reduce((value, layer) => value * Number(layer.pfd), modified)
  return {
    status: 'complete',
    initiatingFrequencyPerYear: initiating,
    modifiedFrequencyPerYear: modified,
    mitigatedFrequencyPerYear: mitigated,
    modifiers: [...modifiers],
    ipls: normalizedIpls,
    independenceViolations: []
  }
}
