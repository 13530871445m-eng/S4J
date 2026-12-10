import { ACCIMAP_LEVELS } from '../../../shared/config/accimapLevels.js'

function cloneValue(value) {
  if (Array.isArray(value)) return value.map(cloneValue)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cloneValue(item)]))
  }
  return value
}

function normalizeNode(node) {
  return cloneValue(node)
}

/**
 * Normalize sparse trace evidence into the fixed six-level AcciMap order.
 * Missing levels remain visible so the UI can distinguish absent evidence
 * from a fabricated causal node.
 */
export function buildAccimapLayers({ nodes = [] } = {}) {
  const grouped = new Map(ACCIMAP_LEVELS.map((level) => [level.id, []]))
  const sourceNodes = Array.isArray(nodes) ? nodes : []

  for (const node of sourceNodes) {
    const levelId = Number(node?.accimapLevel)
    if (!Number.isInteger(levelId) || !grouped.has(levelId)) continue
    if (!node?.id || !String(node?.label || '').trim()) continue
    grouped.get(levelId).push(normalizeNode(node))
  }

  return ACCIMAP_LEVELS.map((level) => {
    const layerNodes = grouped.get(level.id)
    return {
      id: `accimap-layer-${level.id}`,
      levelId: level.id,
      levelLabel: level.label,
      color: level.color,
      dataStatus: layerNodes.length > 0 ? 'available' : 'insufficient',
      nodes: layerNodes
    }
  })
}
