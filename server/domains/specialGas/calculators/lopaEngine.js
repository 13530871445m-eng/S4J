export function evaluateLopa({ initiatingFrequencyPerYear, modifiers = [], ipls = [] } = {}) {
  if (initiatingFrequencyPerYear === undefined || initiatingFrequencyPerYear === null || !Number.isFinite(Number(initiatingFrequencyPerYear))) {
    return { status: 'data-insufficient', mitigatedFrequencyPerYear: null, ipls: [] }
  }
  const initiating = Number(initiatingFrequencyPerYear)
  if (initiating < 0) throw new Error('启动事件频率不能为负')
  const groups = new Set()
  for (const layer of ipls) {
    const pfd = Number(layer.pfd)
    if (!Number.isFinite(pfd) || pfd <= 0 || pfd > 1) throw new Error('保护层 PFD 必须位于 (0,1]')
    const group = String(layer.independentGroup || layer.id || '')
    if (!group || groups.has(group)) throw new Error('保护层不独立')
    groups.add(group)
  }
  const modified = modifiers.reduce((value, factor) => value * Number(factor), initiating)
  const mitigated = ipls.reduce((value, layer) => value * Number(layer.pfd), modified)
  return { status: 'complete', initiatingFrequencyPerYear: initiating, modifiedFrequencyPerYear: modified, mitigatedFrequencyPerYear: mitigated, modifiers: [...modifiers], ipls: ipls.map((layer) => ({ ...layer })) }
}

