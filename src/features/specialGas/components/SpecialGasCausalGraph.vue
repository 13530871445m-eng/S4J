<script setup>
import { computed } from 'vue'
import AccimapWaterfall from '@/components/analysis/AccimapWaterfall.vue'

const props = defineProps({
  graph: { type: Object, default: () => ({ nodes: [], edges: [] }) }
})
const emit = defineEmits(['open-evidence', 'select-node'])

const LANE_DEFS = Object.freeze([
  { id: 'lane-management', levelId: 4, levelLabel: '管理与复核', types: ['management'] },
  { id: 'lane-equipment', levelId: 3, levelLabel: '设备与偏差', types: ['equipment', 'failure-mode', 'deviation'] },
  { id: 'lane-barrier', levelId: 2, levelLabel: '屏障与联锁', types: ['barrier', 'detector', 'interlock', 'shutdown'] },
  { id: 'lane-consequence', levelId: 1, levelLabel: '释放与后果', types: ['release', 'consequence'] }
])

const fourLanes = computed(() => LANE_DEFS.map((lane) => ({
  ...lane,
  color: '#0f4c5c',
  dataStatus: (props.graph?.nodes || []).some((node) => lane.types.includes(node.type)) ? 'available' : 'insufficient',
  nodes: (props.graph?.nodes || []).filter((node) => lane.types.includes(node.type)).map((node) => ({
    id: node.id,
    label: node.label,
    evidenceRefs: node.evidenceRefs || [],
    validationStatus: 'research'
  }))
})))

function onLaneSelect(node) {
  emit('select-node', node)
  emit('open-evidence', node?.evidenceRefs?.[0] || node?.id)
}

const NODE_WIDTH = 152
const NODE_HEIGHT = 48
const COL_GAP = 104
const ROW_GAP = 26
const PAD_X = 28
const PAD_Y = 46

const LAYER_ORDER = Object.freeze({
  management: 0,
  equipment: 1,
  'failure-mode': 2,
  deviation: 2,
  barrier: 3,
  detector: 4,
  interlock: 5,
  shutdown: 5,
  release: 6,
  consequence: 7
})

const TYPE_LABELS = Object.freeze({
  management: '管理复核',
  equipment: '设备模板',
  'failure-mode': '失效模式',
  deviation: '工艺偏差',
  barrier: '安全屏障',
  detector: '气体探测',
  interlock: '联锁控制',
  shutdown: '紧急切断',
  release: '泄漏源项',
  consequence: '后果阈值'
})

const RELATION_LABELS = Object.freeze({
  causes: '导致',
  enables: '促成',
  prevents: '阻断',
  mitigates: '缓解',
  isolates: '隔离',
  detects: '探测',
  governs: '管控',
  controls: '控制',
  triggers: '触发',
  leads_to: '引发',
  'leads-to': '引发',
  produces: '产生',
  escalates: '演化为'
})

function layerRank(type) {
  return Object.prototype.hasOwnProperty.call(LAYER_ORDER, type) ? LAYER_ORDER[type] : 8
}

function typeLabel(type) {
  return TYPE_LABELS[type] || '关联节点'
}

function relationLabel(relation) {
  return RELATION_LABELS[relation] || relation || '关联'
}

function shortLabel(text, maxChars = 12) {
  const value = String(text || '')
  return value.length > maxChars ? `${value.slice(0, maxChars - 1)}…` : value
}

const layout = computed(() => {
  const rawNodes = Array.isArray(props.graph?.nodes) ? props.graph.nodes : []
  const rawEdges = Array.isArray(props.graph?.edges) ? props.graph.edges : []
  if (!rawNodes.length) {
    return { width: 640, height: 180, columns: [], nodes: [], edges: [] }
  }

  const bucketMap = new Map()
  for (const node of rawNodes) {
    const rank = layerRank(node?.type)
    if (!bucketMap.has(rank)) bucketMap.set(rank, [])
    bucketMap.get(rank).push(node)
  }

  const orderedRanks = [...bucketMap.keys()].sort((a, b) => a - b)
  const maxRows = Math.max(1, ...orderedRanks.map((rank) => bucketMap.get(rank).length))
  const contentHeight = maxRows * NODE_HEIGHT + Math.max(0, maxRows - 1) * ROW_GAP
  const height = Math.max(210, PAD_Y * 2 + contentHeight)
  const width = Math.max(
    640,
    PAD_X * 2 + orderedRanks.length * NODE_WIDTH + Math.max(0, orderedRanks.length - 1) * COL_GAP
  )

  const nodeMap = new Map()
  const positionedNodes = []
  const columns = []

  orderedRanks.forEach((rank, colIndex) => {
    const group = bucketMap.get(rank)
    const x = PAD_X + colIndex * (NODE_WIDTH + COL_GAP)
    const groupHeight = group.length * NODE_HEIGHT + Math.max(0, group.length - 1) * ROW_GAP
    const startY = PAD_Y + (contentHeight - groupHeight) / 2
    columns.push({
      key: `${rank}-${colIndex}`,
      x: x + NODE_WIDTH / 2,
      label: typeLabel(group[0]?.type)
    })

    group.forEach((node, rowIndex) => {
      const y = startY + rowIndex * (NODE_HEIGHT + ROW_GAP)
      const positioned = {
        ...node,
        x,
        y,
        colIndex,
        cx: x + NODE_WIDTH / 2,
        cy: y + NODE_HEIGHT / 2,
        typeText: typeLabel(node.type),
        shortText: shortLabel(node.label || node.id)
      }
      positionedNodes.push(positioned)
      nodeMap.set(node.id, positioned)
    })
  })

  const positionedEdges = rawEdges
    .map((edge, index) => {
      const source = nodeMap.get(edge?.source)
      const target = nodeMap.get(edge?.target)
      if (!source || !target) return null

      let startX
      let startY
      let endX
      let endY
      let path
      let labelX
      let labelY

      if (source.colIndex < target.colIndex) {
        startX = source.x + NODE_WIDTH
        startY = source.cy
        endX = target.x
        endY = target.cy
        const curveSpan = Math.max(36, (endX - startX) * 0.45)
        const c1x = startX + curveSpan
        const c2x = endX - curveSpan
        path = `M ${startX} ${startY} C ${c1x} ${startY}, ${c2x} ${endY}, ${endX} ${endY}`
        labelX = (startX + endX) / 2
        labelY = (startY + endY) / 2 - (index % 2 === 0 ? 8 : -10)
      } else if (source.colIndex > target.colIndex) {
        startX = source.x
        startY = source.cy
        endX = target.x + NODE_WIDTH
        endY = target.cy
        const arcOffset = Math.max(24, Math.min(source.y, target.y) - 24 - (index % 3) * 12)
        const midX = (startX + endX) / 2
        path = `M ${startX} ${startY} Q ${midX} ${arcOffset}, ${endX} ${endY}`
        labelX = midX
        labelY = Math.max(24, (startY + 2 * arcOffset + endY) / 4)
      } else {
        startX = source.x + NODE_WIDTH
        startY = source.cy
        endX = target.x + NODE_WIDTH
        endY = target.cy
        const ctrlX = startX + 38 + (index % 2) * 14
        const midY = (startY + endY) / 2
        path = `M ${startX} ${startY} Q ${ctrlX} ${midY}, ${endX} ${endY}`
        labelX = ctrlX + 6
        labelY = midY
      }

      const text = relationLabel(edge.relation)
      const pillWidth = Math.max(42, text.length * 13 + 14)

      return {
        key: `${edge.source}->${edge.target}:${edge.relation || index}`,
        source: edge.source,
        target: edge.target,
        relation: edge.relation || '',
        relationText: text,
        path,
        labelX,
        labelY,
        pillWidth
      }
    })
    .filter(Boolean)

  return { width, height, columns, nodes: positionedNodes, edges: positionedEdges }
})
</script>

<template>
  <section class="causal-graph" aria-labelledby="special-gas-causal-graph-title">
    <header class="causal-graph__header">
      <h3 id="special-gas-causal-graph-title">因果证据图</h3>
      <span class="causal-graph__meta">节点 {{ layout.nodes.length }} · 有向边 {{ layout.edges.length }}</span>
    </header>
    <AccimapWaterfall :layers="fourLanes" compact @select-node="onLaneSelect" />

    <p v-if="!layout.nodes.length" class="empty">暂无因果图节点数据。</p>
    <div v-else class="graph-scroll">
      <svg
        :viewBox="`0 0 ${layout.width} ${layout.height}`"
        role="img"
        aria-label="特气因果证据图"
        :data-edge-count="layout.edges.length"
      >
        <defs>
          <marker
            id="sg-causal-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" class="edge-arrow" />
          </marker>
        </defs>

        <g class="layer-headers" aria-hidden="true">
          <text
            v-for="col in layout.columns"
            :key="col.key"
            :x="col.x"
            y="18"
            text-anchor="middle"
            class="layer-header-text"
          >
            {{ col.label }}
          </text>
        </g>

        <g class="edges-layer">
          <g
            v-for="edge in layout.edges"
            :key="edge.key"
            class="edge-group"
            :data-edge-source="edge.source"
            :data-edge-target="edge.target"
            :data-edge-relation="edge.relation"
          >
            <path
              :d="edge.path"
              class="edge-path"
              :class="`edge-path--${edge.relation || 'default'}`"
              marker-end="url(#sg-causal-arrow)"
            />
            <rect
              :x="edge.labelX - edge.pillWidth / 2"
              :y="edge.labelY - 10"
              :width="edge.pillWidth"
              height="20"
              rx="10"
              class="edge-label-bg"
            />
            <text
              :x="edge.labelX"
              :y="edge.labelY + 4"
              text-anchor="middle"
              class="edge-label"
            >
              {{ edge.relationText }}
            </text>
          </g>
        </g>

        <g class="nodes-layer">
          <g
            v-for="node in layout.nodes"
            :key="node.id"
            class="node-group"
            :class="`node-group--${node.type || 'default'}`"
            :transform="`translate(${node.x},${node.y})`"
            role="button"
            tabindex="0"
            @click="emit('open-evidence', node.evidenceRefs?.[0])"
            @keydown.enter.prevent="emit('open-evidence', node.evidenceRefs?.[0])"
          >
            <title>{{ node.typeText }}：{{ node.label }}</title>
            <rect :width="NODE_WIDTH" :height="NODE_HEIGHT" rx="9" class="node-box" />
            <text x="10" y="17" class="node-type">{{ node.typeText }}</text>
            <text x="10" y="36" class="node-title">{{ node.shortText }}</text>
          </g>
        </g>
      </svg>
    </div>

    <div v-if="layout.nodes.length" class="node-list">
      <button
        v-for="node in layout.nodes"
        :key="`button-${node.id}`"
        type="button"
        @click="emit('open-evidence', node.evidenceRefs?.[0])"
      >
        {{ node.label }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.causal-graph { display: grid; gap: 10px; }
.causal-graph__header { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
h3 { margin: 0; font-size: var(--s4j-text-lg); }
.causal-graph__meta { color: var(--s4j-text-secondary); font-family: var(--s4j-font-mono); font-size: var(--s4j-text-xs); }
.empty { margin: 0; color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); }
.graph-scroll { overflow-x: auto; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); }
svg { display: block; width: 100%; min-height: 210px; }
.layer-header-text { fill: var(--s4j-text-muted); font-size: 11px; font-weight: 600; }
.edge-path { fill: none; stroke: var(--s4j-border-strong); stroke-width: 1.8; }
.edge-path--causes, .edge-path--enables, .edge-path--leads-to, .edge-path--leads_to { stroke: var(--s4j-accent); }
.edge-path--prevents, .edge-path--mitigates, .edge-path--isolates, .edge-path--detects, .edge-path--controls, .edge-path--governs { stroke: var(--s4j-info); }
.edge-arrow { fill: var(--s4j-accent-soft); }
.edge-label-bg { fill: var(--s4j-surface); stroke: var(--s4j-border-hover); stroke-width: 1; }
.edge-label { fill: var(--s4j-text-secondary); font-size: 11px; font-weight: 600; }
.node-group { cursor: pointer; }
.node-box { fill: var(--s4j-surface-elevated); stroke: var(--s4j-accent-border); stroke-width: 1.4; }
.node-group--barrier .node-box,
.node-group--detector .node-box,
.node-group--interlock .node-box,
.node-group--shutdown .node-box { stroke: var(--s4j-info); }
.node-group--release .node-box, .node-group--consequence .node-box { stroke: var(--risk-medium); }
.node-group:hover .node-box, .node-group:focus-visible .node-box { stroke: var(--s4j-accent); stroke-width: 2; }
.node-type { fill: var(--s4j-text-muted); font-size: 10px; }
.node-title { fill: var(--s4j-text-primary); font-size: 12px; font-weight: 600; }
.node-list { display: flex; flex-wrap: wrap; gap: 8px; }
button { min-height: 44px; padding: 0 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); color: var(--s4j-accent-soft); background: transparent; cursor: pointer; }
button:hover, button:focus-visible { border-color: var(--s4j-accent-border); background: var(--s4j-accent-bg); outline: none; }
</style>
