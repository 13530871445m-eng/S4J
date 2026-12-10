/**
 * 熵权法 + Shannon 熵融合多源后验概率
 * 标准: D. Mackay (2003) Information Theory, Inference, and Learning Algorithms
 *       J. Denzau & D. North (1994) 共享心智模型
 */
function clamp01(v) { return Math.max(0, Math.min(1, Number.isFinite(Number(v)) ? Number(v) : 0)) }

function shannonEntropy(distribution) {
  const values = Array.isArray(distribution) ? distribution : [distribution]
  let h = 0
  values.forEach((p) => {
    const x = clamp01(p)
    if (x > 0 && x < 1) h -= x * Math.log2(x) + (1 - x) * Math.log2(1 - x)
  })
  return h
}

function entropyWeight(values) {
  if (values.length === 0) return []
  const entropies = values.map(shannonEntropy)
  const maxEntropy = Math.log2(2)
  const divergences = entropies.map((h) => maxEntropy - h)
  const sum = divergences.reduce((a, b) => a + b, 0)
  if (sum <= 0) return values.map(() => 1 / values.length)
  return divergences.map((d) => d / sum)
}

export function entropyWeightedFusion(sources = []) {
  if (!Array.isArray(sources) || sources.length === 0) {
    return { value: 0, weights: [], entropies: [] }
  }
  const values = sources.map((s) => clamp01(s.value))
  const entropies = sources.map((s) => shannonEntropy([clamp01(s.value)]))
  const weights = entropyWeight(values)
  const fused = values.reduce((sum, v, i) => sum + v * weights[i], 0)
  return {
    value: Number(clamp01(fused).toFixed(4)),
    weights: weights.map((w) => Number(w.toFixed(4))),
    entropies: entropies.map((e) => Number(e.toFixed(4)))
  }
}

export function fuseBnGnn({ bnProbability, gnnProbability, probabilityRatio } = {}) {
  const sources = []
  const meta = []
  if (Number.isFinite(Number(gnnProbability))) {
    sources.push({ value: gnnProbability, label: 'gnn' })
    meta.push('gnn')
  }
  if (Number.isFinite(Number(bnProbability))) {
    sources.push({ value: bnProbability, label: 'bn' })
    meta.push('bn')
  }
  if (Number.isFinite(Number(probabilityRatio))) {
    sources.push({ value: probabilityRatio, label: 'analytics' })
    meta.push('analytics')
  }
  if (sources.length === 0) return 0
  if (sources.length === 1) return clamp01(sources[0].value)
  const { value, weights } = entropyWeightedFusion(sources)
  return Number(value.toFixed(4))
}
