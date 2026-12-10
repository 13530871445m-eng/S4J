import { toSafeNumber, parseEconomicLoss } from '@shared/utils/dataFormat.js'
import { ALGO_MODE } from '@shared/config/algorithmConfig.js'

/**
 * 因果重要度加权（非 EF 严重度分类）
 *
 * v1.2 修正（A2+U2 + A3）:
 *   - 删除对 ccpsSeverity.computeSeverityWeight 的依赖（A3 已删除该函数，EF 概念在 GB 6721-2025 已移除）
 *   - 本函数仅用于 causalMetrics.computeCausalImportance 中的加权聚合（omega），
 *     不是 GB 6721-2025 严重度分类。alpha 加权（death + 0.5*injury + 0.3*loss）作为
 *     因果聚合权重保留，与 ccpsSeverity.js#classifyCcpsSeverity 的四级后果分级无关。
 *   - 支持 ALGO_MODE.severity 显式禁用（null / 'disabled'）：返回 null，调用方需处理空值
 */

export function computePseudoLabel(nodes, edges) {
  return nodes.map(node => {
    const inDeg = edges.filter(e => e.to === node.id).length
    const outDeg = edges.filter(e => e.from === node.id).length
    return {
      nodeId: node.id,
      label: node.label,
      inDegree: inDeg,
      outDegree: outDeg,
      pseudoLabel: nodes.length > 0 ? (inDeg + outDeg) / nodes.length : 0
    }
  })
}

export function computeMutualInformation(graphs) {
  const N = graphs.length
  if (N === 0) return {}
  const marginals = {}
  const cooccurrence = {}

  graphs.forEach(graph => {
    const causes = [...new Set(graph.nodes.map(n => n.causeNum).filter(Boolean))]
    causes.forEach(c => {
      marginals[c] = (marginals[c] || 0) + 1
    })
    for (let i = 0; i < causes.length; i++) {
      for (let j = i + 1; j < causes.length; j++) {
        const key = `${Math.min(causes[i], causes[j])}-${Math.max(causes[i], causes[j])}`
        cooccurrence[key] = (cooccurrence[key] || 0) + 1
      }
    }
  })

  const miMatrix = {}
  Object.entries(cooccurrence).forEach(([key, count]) => {
    const [i, j] = key.split('-').map(Number)
    const p_xy = count / N
    const p_x = (marginals[i] || 0) / N
    const p_y = (marginals[j] || 0) / N
    miMatrix[key] = p_xy > 0 && p_x > 0 && p_y > 0
      ? Number((p_xy * Math.log2(p_xy / (p_x * p_y))).toFixed(4))
      : 0
  })
  return miMatrix
}

export function computeSeverityWeightLegacy(accident, alpha = 0.7) {
  const d = toSafeNumber(accident.死亡人数) + 0.5 * toSafeNumber(accident.受伤人数)
  const p = parseEconomicLoss(accident.经济损失) ?? 0
  return alpha * d + (1 - alpha) * p
}

/**
 * 因果重要度加权（omega）
 *
 * 注意：这不是 GB 6721-2025 严重度分类，而是 causalMetrics 内部用于加权聚合的权重系数。
 * 严重度分类请使用 ccpsSeverity.js#classifyCcpsSeverity（CCPS 四级）。
 *
 * v1.2（A2+U2）:
 *   - 显式禁用（null / 'disabled'）时返回 null，调用方需处理空值
 *   - v2 path 已删除（ccpsSeverity.computeSeverityWeight 在 A3 中移除）
 */
export function computeSeverityWeight(accident, alpha = 0.7) {
  if (ALGO_MODE.severity === null || ALGO_MODE.severity === 'disabled') return null
  // v1.2 后：v1_heuristic 与 v2_ccps 都用同一套 alpha 加权（仅作为因果聚合权重）
  return computeSeverityWeightLegacy(accident, alpha)
}

export function computeCausalImportance(allGraphs, allAccidents) {
  const scoreSum = {}
  const weightSum = {}
  const nodeLabels = {}

  allGraphs.forEach((graph, k) => {
    const accident = allAccidents[k]
    const omega = computeSeverityWeight(accident)
    // v1.2（A2+U2）：severity 显式禁用时跳过该图（避免 null * pseudoLabel 静默退化为 0）
    if (omega == null) return
    const pseudoLabels = computePseudoLabel(graph.nodes, graph.edges)

    pseudoLabels.forEach(({ nodeId, label, pseudoLabel }) => {
      scoreSum[nodeId] = (scoreSum[nodeId] || 0) + omega * pseudoLabel
      weightSum[nodeId] = (weightSum[nodeId] || 0) + omega
      nodeLabels[nodeId] = label || nodeId
    })
  })

  const scores = Object.entries(scoreSum).map(([nodeId, sum]) => ({
    nodeId,
    label: nodeLabels[nodeId] || nodeId,
    score: weightSum[nodeId] > 0 ? Number((sum / weightSum[nodeId]).toFixed(4)) : 0
  })).sort((a, b) => b.score - a.score)

  const sortedScores = scores.map(s => s.score)
  const p75 = sortedScores[Math.floor(sortedScores.length * 0.75)] || 0
  const p50 = sortedScores[Math.floor(sortedScores.length * 0.50)] || 0

  return { scores, thresholds: { level1: p75, level2: p50 } }
}

export function computePageRank(nodes, edges, iterations = 100) {
  const damping = 0.85
  const nodeIds = nodes.map(n => n.id)
  const N = nodeIds.length
  if (N === 0) return {}
  let ranks = Object.fromEntries(nodeIds.map(id => [id, 1 / N]))

  for (let iter = 0; iter < iterations; iter++) {
    const newRanks = {}
    nodeIds.forEach(id => {
      const incoming = edges.filter(e => e.to === id).map(e => e.from)
      const sum = incoming.reduce((acc, fromId) =>
        acc + (ranks[fromId] || 0) / Math.max(1, edges.filter(e => e.from === fromId).length), 0)
      newRanks[id] = (1 - damping) / N + damping * sum
    })
    ranks = newRanks
  }
  return ranks
}

export function computeBetweenness(nodes, edges) {
  const nodeIds = nodes.map(n => n.id)
  const N = nodeIds.length
  const betweenness = Object.fromEntries(nodeIds.map(id => [id, 0]))

  for (let s = 0; s < N; s++) {
    const source = nodeIds[s]
    const stack = []
    const predecessors = Object.fromEntries(nodeIds.map(id => [id, []]))
    const sigma = Object.fromEntries(nodeIds.map(id => [id, 0]))
    const dist = Object.fromEntries(nodeIds.map(id => [id, -1]))
    const delta = Object.fromEntries(nodeIds.map(id => [id, 0]))
    sigma[source] = 1
    dist[source] = 0
    const queue = [source]

    while (queue.length > 0) {
      const v = queue.shift()
      stack.push(v)
      const neighbors = edges.filter(e => e.from === v).map(e => e.to)
        .concat(edges.filter(e => e.to === v).map(e => e.from))
      neighbors.forEach(w => {
        if (dist[w] < 0) {
          queue.push(w)
          dist[w] = dist[v] + 1
        }
        if (dist[w] === dist[v] + 1) {
          sigma[w] += sigma[v]
          predecessors[w].push(v)
        }
      })
    }

    while (stack.length > 0) {
      const w = stack.pop()
      predecessors[w].forEach(v => {
        delta[v] += (sigma[v] / sigma[w]) * (1 + delta[w])
      })
      if (w !== source) {
        betweenness[w] += delta[w]
      }
    }
  }

  const norm = (N - 1) * (N - 2)
  return Object.fromEntries(
    Object.entries(betweenness).map(([id, b]) => [id, norm > 0 ? b / norm : 0])
  )
}

export function simulateGCN(nodes, edges) {
  const pageRank = computePageRank(nodes, edges)
  const pseudoLabels = computePseudoLabel(nodes, edges)
  return nodes.map(node => ({
    nodeId: node.id,
    gcnScore: Number(((pageRank[node.id] || 0) * 0.6 + (pseudoLabels.find(p => p.nodeId === node.id)?.pseudoLabel || 0) * 0.4).toFixed(4))
  }))
}
