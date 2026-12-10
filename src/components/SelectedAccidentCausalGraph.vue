<script setup>
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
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
  const limitedNodes = (Array.isArray(props.graph?.nodes) ? props.graph.nodes : []).slice(0, 25)
  const nodeIds = new Set(limitedNodes.map((node) => String(node.id)))
  const limitedEdges = (Array.isArray(props.graph?.edges) ? props.graph.edges : [])
    .filter((edge) => nodeIds.has(String(edge.from)) && nodeIds.has(String(edge.to)))
    .slice(0, 40)
  return { limitedNodes, limitedEdges }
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
            ? { background: '#7c3aed', border: '#c4b5fd' }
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
    <div ref="containerRef" class="causal-graph-canvas" />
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
</template>

<style scoped>
.causal-graph-shell { position:relative; width:100%; height:100%; min-height:360px; overflow:hidden; border-radius:12px; background:radial-gradient(circle at 50% 45%,var(--s4j-accent-bg),transparent 46%),var(--s4j-bg); }.causal-graph-canvas { width:100%; height:100%; min-height:360px; }.graph-state { position:absolute; inset:0; display:grid; place-items:center; color:var(--s4j-text-soft); background:color-mix(in srgb, var(--s4j-bg) 60%, transparent); }.graph-state.error { color:var(--risk-high); }.graph-legend { position:absolute; top:12px; left:12px; display:flex; flex-wrap:wrap; gap:8px 12px; max-width:calc(100% - 24px); padding:8px 10px; border:1px solid var(--s4j-border-strong); border-radius:8px; background:color-mix(in srgb, var(--s4j-surface) 92%, transparent); color:var(--s4j-text-primary); font-size:13px; }.graph-legend span { display:flex; align-items:center; gap:5px; }.graph-legend i { width:10px; height:10px; border-radius:50%; background:var(--s4j-accent); }.graph-legend i.event { background:var(--risk-extreme); }.graph-legend i.direct { background:var(--risk-high); }.graph-legend i.consequence { border-radius:2px; background:#7c3aed; }.node-evidence { position:absolute; right:12px; bottom:12px; width:min(360px,calc(100% - 24px)); max-height:calc(100% - 76px); overflow:auto; padding:14px; border:1px solid var(--s4j-border-strong); border-radius:12px; background:color-mix(in srgb, var(--s4j-surface) 96%, transparent); color:var(--s4j-text-primary); box-shadow:var(--s4j-shadow-panel); }.node-evidence strong { display:block; margin-bottom:10px; font-size:14px; }.node-evidence dl { margin:0; }.node-evidence dl>div { display:grid; grid-template-columns:88px 1fr; gap:8px; margin-top:7px; font-size:13px; line-height:1.5; }.node-evidence dt { color:var(--s4j-text-soft); }.node-evidence dd { margin:0; overflow-wrap:anywhere; }
</style>
