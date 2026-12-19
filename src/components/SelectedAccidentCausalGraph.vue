<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { resolveThemeColors, onThemeChange } from '@/composables/useThemeColors'

const props = defineProps({
  active: { type: Boolean, default: false },
  graph: { type: Object, default: () => ({ nodes: [], edges: [] }) },
  networkLoader: { type: Function, default: () => import('vis-network/standalone') }
})

const containerRef = ref(null)
const selectedNode = ref(null)
const loading = ref(false)
const error = ref('')
const nodeFilter = ref('all')
const nodeQuery = ref('')
const nodeFilters = [
  { value: 'all', label: '全部' },
  { value: 'event', label: '事件' },
  { value: 'direct-cause', label: '直接原因' },
  { value: 'condition', label: '系统条件' },
  { value: 'consequence', label: '后果' }
]

let network = null
let generation = 0
let graphSignatureValue = ''
const handlers = []

function destroyNetwork() {
  generation += 1
  loading.value = false
  if (network) {
    handlers.forEach(([event, handler]) => network.off?.(event, handler))
    handlers.length = 0
    network.destroy()
  }
  network = null
  graphSignatureValue = ''
  selectedNode.value = null
}

function graphData() {
  const sourceNodes = Array.isArray(props.graph?.nodes) ? props.graph.nodes : []
  const sourceEdges = Array.isArray(props.graph?.edges) ? props.graph.edges : []
  const filteredNodes = nodeFilter.value === 'all'
    ? sourceNodes
    : sourceNodes.filter((node) => node.type === nodeFilter.value)
  const limitedNodes = filteredNodes.slice(0, 25)
  const nodeIds = new Set(limitedNodes.map((node) => String(node.id)))
  const limitedEdges = sourceEdges
    .filter((edge) => nodeIds.has(String(edge.from)) && nodeIds.has(String(edge.to)))
    .slice(0, 40)
  return {
    limitedNodes,
    limitedEdges,
    totalNodes: Number(props.graph?.sourceNodeCount || sourceNodes.length),
    totalEdges: Number(props.graph?.sourceEdgeCount || sourceEdges.length)
  }
}

function graphSignature({ limitedNodes, limitedEdges } = graphData()) {
  return JSON.stringify({
    nodes: limitedNodes.map((node) => [String(node.id), node.type || '', node.label || '']),
    edges: limitedEdges.map((edge, index) => [
      String(edge.id ?? `${edge.from}->${edge.to}:${index}`),
      String(edge.from),
      String(edge.to)
    ])
  })
}

function bind(event, handler) {
  network.on(event, handler)
  handlers.push([event, handler])
}

async function createNetwork() {
  if (!props.active) {
    destroyNetwork()
    return
  }
  const nextSignature = graphSignature()
  if (network && nextSignature === graphSignatureValue) {
    const selectedId = selectedNode.value?.id
    if (selectedId != null) {
      const { limitedNodes } = graphData()
      selectedNode.value = limitedNodes.find((node) => String(node.id) === String(selectedId)) || selectedNode.value
    }
    return
  }
  destroyNetwork()
  await nextTick()
  if (!containerRef.value) return
  const currentGeneration = generation
  loading.value = true
  error.value = ''
  try {
    const { Network, DataSet } = await props.networkLoader()
    if (!props.active || currentGeneration !== generation || !containerRef.value) {
      if (currentGeneration === generation) loading.value = false
      return
    }
    const { limitedNodes, limitedEdges } = graphData()
    // 主题配色（tokens v2）：节点/连线色随主题切换重绘（§6）
    const themeColors = resolveThemeColors()
    const nodes = new DataSet(limitedNodes.map((node) => ({
      ...node,
      shape: node.type === 'event' ? 'diamond' : node.type === 'consequence' ? 'box' : 'dot',
      size: node.type === 'event' ? 28 : 20,
      color: node.type === 'event'
        ? { background: themeColors.riskExtreme, border: themeColors.riskHigh }
        : node.type === 'direct-cause'
          ? { background: themeColors.riskHigh, border: themeColors.riskMedium }
          : node.type === 'consequence'
            ? { background: themeColors.nodeConsequence, border: themeColors.nodeConsequenceBorder }
            : { background: themeColors.accent, border: themeColors.accentHover },
      font: { color: themeColors.textPrimary, face: 'Microsoft YaHei', size: 13 }
    })))
    const edges = new DataSet(limitedEdges.map((edge) => ({
      ...edge,
      arrows: 'to',
      color: { color: themeColors.edge },
      font: { color: themeColors.textSecondary, size: 10, strokeWidth: 0 },
      smooth: { enabled: true, type: 'cubicBezier', roundness: 0.24 }
    })))
    network = new Network(containerRef.value, { nodes, edges }, {
      autoResize: true,
      interaction: { hover: true, navigationButtons: true, keyboard: true },
      layout: {
        hierarchical: {
          enabled: true,
          direction: 'LR',
          sortMethod: 'directed',
          levelSeparation: 170,
          nodeSpacing: 120,
          treeSpacing: 180,
          blockShifting: true,
          edgeMinimization: true,
          parentCentralization: true
        }
      },
      physics: {
        enabled: false
      }
    })
    graphSignatureValue = graphSignature({ limitedNodes, limitedEdges })
    bind('click', (event) => {
      const nodeId = event.nodes?.[0]
      selectedNode.value = limitedNodes.find((node) => String(node.id) === String(nodeId)) || null
    })
  } catch (cause) {
    error.value = cause?.message || '因果图加载失败'
  } finally {
    if (currentGeneration === generation) loading.value = false
  }
}

const visibleGraph = computed(() => graphData())
const graphSummary = computed(() => `单事故因果图，当前显示 ${visibleGraph.value.limitedNodes.length} 个节点、${visibleGraph.value.limitedEdges.length} 条边`)
const truncated = computed(() => visibleGraph.value.totalNodes > 25 || visibleGraph.value.totalEdges > 40)

function fitView() {
  network?.fit?.({ animation: false })
}

function focusNode(node) {
  if (!node || !network) {
    selectedNode.value = node || null
    return
  }
  selectedNode.value = node
  network.selectNodes?.([node.id])
  network.focus?.(node.id, { animation: false, scale: 1 })
}

function locateNode() {
  const term = nodeQuery.value.trim()
  if (!term) return
  const match = visibleGraph.value.limitedNodes.find((node) => String(node.label || '').includes(term) || String(node.id) === term)
  if (match) focusNode(match)
}

watch(
  [() => props.active, () => graphSignature()],
  () => {
    if (props.active) createNetwork()
    else destroyNetwork()
  },
  { immediate: true }
)

// 主题切换：失效签名缓存强制重建（只换配色，不动布局）
let unsubscribeThemeChange = () => {}
onMounted(() => {
  unsubscribeThemeChange = onThemeChange(() => {
    graphSignatureValue = ''
    if (props.active) createNetwork()
  })
})
onUnmounted(() => unsubscribeThemeChange())

onUnmounted(destroyNetwork)
</script>

<template>
  <div class="causal-graph-shell">
    <div class="graph-toolbar">
      <button type="button" @click="fitView">适配视口</button>
      <label>节点类型
        <select v-model="nodeFilter" aria-label="按节点类型筛选">
          <option v-for="option in nodeFilters" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
      </label>
      <label>节点搜索
        <input v-model="nodeQuery" type="search" aria-label="节点搜索定位" placeholder="输入节点名称" @keydown.enter.prevent="locateNode" />
      </label>
      <button type="button" @click="locateNode">定位</button>
    </div>
    <p v-if="truncated" class="graph-truncation" role="status">已按相关性截取前 {{ Math.min(25, visibleGraph.totalNodes) }}/{{ visibleGraph.totalNodes }} 个节点、{{ Math.min(40, visibleGraph.totalEdges) }}/{{ visibleGraph.totalEdges }} 条边</p>
    <div class="causal-graph-stage">
    <div ref="containerRef" class="causal-graph-canvas" role="img" :aria-label="graphSummary" />
    <div v-if="loading" class="graph-state">正在按需加载图谱引擎…</div>
    <div v-else-if="error" class="graph-state error">{{ error }}</div>
    <div class="graph-legend" aria-label="因果图图例">
      <span><i class="event" />事故事件</span>
      <span><i class="direct" />直接原因</span>
      <span><i class="condition" />系统条件</span>
      <span><i class="consequence" />事故后果</span>
    </div>
    <aside v-if="selectedNode" class="node-evidence">
      <strong>{{ selectedNode.label }}</strong>
      <dl>
        <div><dt>证据类型</dt><dd>{{ selectedNode.evidenceKind }}</dd></div>
        <div><dt>证据引用</dt><dd>{{ (selectedNode.evidenceRefs || [selectedNode.sourceRef].filter(Boolean)).join('、') || '—' }}</dd></div>
        <div><dt>验证状态</dt><dd>{{ selectedNode.validationStatus || '未说明' }}</dd></div>
        <div><dt>来源字段</dt><dd>{{ selectedNode.sourceField }}</dd></div>
        <div><dt>案例 ID</dt><dd>{{ (selectedNode.caseIds || []).join('、') || '—' }}</dd></div>
        <div><dt>算法版本</dt><dd>{{ selectedNode.algorithmVersion || '—' }}</dd></div>
      </dl>
    </aside>
    </div>
    <details class="graph-node-list">
      <summary>节点文本清单</summary>
      <ul>
        <li v-for="node in visibleGraph.limitedNodes" :key="node.id">
          <button type="button" @click="focusNode(node)">{{ node.label || node.id }}</button>
        </li>
      </ul>
    </details>
  </div>
</template>

<style scoped>
.causal-graph-shell { position:relative; width:100%; height:100%; min-height:360px; overflow:hidden; border-radius:var(--s4j-radius-panel); background:radial-gradient(circle at 50% 45%,var(--s4j-accent-bg),transparent 46%),var(--s4j-bg); }.causal-graph-canvas { width:100%; height:100%; min-height:360px; }.graph-state { position:absolute; inset:0; display:grid; place-items:center; color:var(--s4j-text-soft); background:color-mix(in srgb, var(--s4j-bg) 60%, transparent); }.graph-state.error { color:var(--risk-high); }.graph-legend { position:absolute; top:12px; left:12px; display:flex; flex-wrap:wrap; gap:8px 12px; max-width:calc(100% - 24px); padding:8px 10px; border:1px solid var(--s4j-border-strong); border-radius:var(--s4j-radius-control); background:color-mix(in srgb, var(--s4j-surface) 92%, transparent); color:var(--s4j-text-primary); font-size:13px; }.graph-legend span { display:flex; align-items:center; gap:5px; }.graph-legend i { width:10px; height:10px; border-radius:50%; background:var(--s4j-accent); }.graph-legend i.event { background:var(--risk-extreme); }.graph-legend i.direct { background:var(--risk-high); }.graph-legend i.consequence { border-radius:2px; background:var(--s4j-node-consequence); }.graph-toolbar { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin-bottom:8px; }.graph-toolbar button,.graph-toolbar select,.graph-toolbar input { min-height:40px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); background:var(--s4j-surface-overlay-strong); color:var(--s4j-text-primary); }.graph-toolbar label { display:flex; align-items:center; gap:6px; color:var(--s4j-text-secondary); font-size:13px; }.graph-truncation { margin:0 0 8px; color:var(--s4j-text-secondary); font-size:13px; }.graph-node-list { margin-top:8px; color:var(--s4j-text-primary); font-size:13px; }.graph-node-list ul { display:grid; gap:4px; margin:8px 0 0; padding:0; list-style:none; }.graph-node-list button { min-height:40px; width:100%; padding:0 10px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); background:transparent; color:inherit; text-align:left; cursor:pointer; }.causal-graph-shell { overflow:auto; display:flex; flex-direction:column; }.causal-graph-stage { position:relative; flex:1; min-height:280px; }.node-evidence { position:absolute; right:12px; bottom:12px; width:min(360px,calc(100% - 24px)); max-height:calc(100% - 76px); overflow:auto; padding:14px; border:1px solid var(--s4j-border-strong); border-radius:var(--s4j-radius-panel); background:color-mix(in srgb, var(--s4j-surface) 96%, transparent); color:var(--s4j-text-primary); box-shadow:var(--s4j-shadow-panel); }.node-evidence strong { display:block; margin-bottom:10px; font-size:var(--s4j-text-md); }.node-evidence dl { margin:0; }.node-evidence dl>div { display:grid; grid-template-columns:88px 1fr; gap:8px; margin-top:7px; font-size:13px; line-height:1.5; }.node-evidence dt { color:var(--s4j-text-soft); }.node-evidence dd { margin:0; overflow-wrap:anywhere; }
</style>
