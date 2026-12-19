<script setup>
import { ref, shallowRef, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import S4jLoading from '@/components/ui/S4jLoading.vue'
import S4jEmptyState from '@/components/ui/S4jEmptyState.vue'
import { resolveThemeColors, onThemeChange } from '@/composables/useThemeColors'

const props = defineProps({
  // SCM 结构学习结果
  dag: {
    type: Object,
    default: () => ({ nodes: [], edges: [], structure_source: 'expert-prior', method: '', limitations: [] })
  },
  // 是否加载中
  loading: { type: Boolean, default: false }
})

const containerRef = ref(null)
const networkInstance = shallowRef(null)
const selectedNode = ref(null)
const rendering = ref(false)
const error = ref('')
let generation = 0
let renderedSignature = ''

// vis-network 不支持 CSS 变量，主题配色统一由 useThemeColors 解析（阶段 3 §6）

// 懒加载 vis-network，使其成为独立 async chunk（避免进入主 bundle）
async function ensureNetwork() {
  const vis = await import('vis-network/standalone/umd/vis-network.min.js')
  return vis
}

function dagSignature() {
  const nodes = props.dag?.nodes || []
  const edges = props.dag?.edges || []
  return JSON.stringify({
    nodes: nodes.map((node) => [String(node.id), node.label || '']),
    edges: edges.map((edge, index) => [
      String(edge.from),
      String(edge.to),
      edge.type || '',
      String(edge.id ?? index)
    ])
  })
}

function destroyNetwork() {
  generation += 1
  renderedSignature = ''
  rendering.value = false
  if (networkInstance.value) {
    try {
      networkInstance.value.destroy()
    } catch {
      // ignore destroy errors
    }
    networkInstance.value = null
  }
  selectedNode.value = null
}

async function renderDag({ force = false } = {}) {
  if (!containerRef.value) return
  if (!props.dag?.nodes?.length) {
    destroyNetwork()
    return
  }
  const signature = dagSignature()
  if (!force && networkInstance.value && signature === renderedSignature) return
  const currentGeneration = generation
  rendering.value = true
  error.value = ''
  try {
    const vis = await ensureNetwork()
    if (currentGeneration !== generation || !containerRef.value) {
      if (currentGeneration === generation) rendering.value = false
      return
    }
    const { Network, DataSet } = vis

    // 主题配色（tokens v2，随主题切换重绘）
    const themeColors = resolveThemeColors()
    const surfaceElevated = themeColors.nodeBg
    const textPrimary = themeColors.textPrimary
    const accent = themeColors.accent
    const accentHover = themeColors.accentHover

    // 销毁旧实例后再创建，避免重复绑定
    if (networkInstance.value) {
      networkInstance.value.destroy()
      networkInstance.value = null
    }
    selectedNode.value = null

    const nodes = new DataSet((props.dag.nodes || []).map((node) => ({
      id: node.id,
      label: node.label || String(node.id),
      shape: 'box',
      margin: 10,
      widthConstraint: { maximum: 160 },
      color: {
        background: surfaceElevated,
        border: accent,
        highlight: { background: accentHover, border: accentHover },
        hover: { background: surfaceElevated, border: accentHover }
      },
      font: {
        color: textPrimary,
        face: "'Segoe UI', 'Microsoft YaHei', sans-serif",
        size: 14,
        strokeWidth: 0
      }
    })))

    const edges = new DataSet((props.dag.edges || []).map((edge, index) => ({
      id: edge.id ?? `e-${edge.from}-${edge.to}-${index}`,
      from: edge.from,
      to: edge.to,
      arrows: edge.type === 'undirected' ? '' : 'to',
      color: {
        color: resolveThemeColors().edge,
        highlight: accent,
        hover: accentHover,
        inherit: false
      },
      smooth: { enabled: true, type: 'cubicBezier', roundness: 0.3 }
    })))

    const network = new Network(containerRef.value, { nodes, edges }, {
      autoResize: true,
      nodes: {
        borderWidth: 1.5,
        borderWidthSelected: 2.5,
        chosen: {
          node(values) { values.transform = 'scale(1.05)' }
        }
      },
      edges: { width: 1.2 },
      layout: {
        hierarchical: {
          enabled: true,
          direction: 'UD',
          sortMethod: 'directed',
          levelSeparation: 130,
          nodeSpacing: 110,
          treeSpacing: 160,
          blockShifting: true,
          edgeMinimization: true,
          parentCentralization: true
        }
      },
      physics: { enabled: false },
      interaction: {
        hover: true,
        navigationButtons: false,
        keyboard: true,
        zoomView: true,
        dragView: true,
        selectConnectedEdges: true
      }
    })

    networkInstance.value = network
    renderedSignature = signature

    network.on('click', (event) => {
      const nodeId = event.nodes?.[0]
      if (nodeId == null) {
        selectedNode.value = null
        return
      }
      const node = (props.dag.nodes || []).find((n) => String(n.id) === String(nodeId))
      if (!node) return
      const connectedEdges = (props.dag.edges || []).filter(
        (e) => String(e.from) === String(nodeId) || String(e.to) === String(nodeId)
      )
      // posterior 可放在 dag.posterior[nodeId] 或 node.posterior
      const posteriorValue = props.dag.posterior?.[nodeId] ?? node.posterior ?? null
      selectedNode.value = {
        id: nodeId,
        label: node.label || String(nodeId),
        edges: connectedEdges,
        posterior: posteriorValue,
        inDegree: connectedEdges.filter((e) => String(e.to) === String(nodeId)).length,
        outDegree: connectedEdges.filter((e) => String(e.from) === String(nodeId)).length
      }
    })
  } catch (cause) {
    error.value = cause?.message || '因果 DAG 渲染失败'
  } finally {
    if (currentGeneration === generation) rendering.value = false
  }
}

let unsubscribeThemeChange = () => {}

onMounted(async () => {
  await nextTick()
  renderDag()
  // 主题切换后重绘（只换配色，不动布局）
  unsubscribeThemeChange = onThemeChange(() => renderDag({ force: true }))
})

watch(() => dagSignature(), () => { renderDag() })

onBeforeUnmount(() => {
  unsubscribeThemeChange()
  destroyNetwork()
})

function sourceLabel(source) {
  return source === 'data-driven' ? '探索性/数据驱动' : '专家先验'
}

function formatProbability(value) {
  if (value == null || Number.isNaN(Number(value))) return '—'
  const num = Number(value)
  // 兼容 0~1 概率与 0~100 百分比
  const percent = num <= 1 ? num * 100 : num
  return `${percent.toFixed(1)}%`
}
</script>

<template>
  <div class="causal-dag-viewer">
    <div class="dag-header">
      <h3>因果结构 DAG</h3>
      <span :class="['source-badge', dag.structure_source]">
        {{ sourceLabel(dag.structure_source) }}
      </span>
      <span v-if="dag.method" class="dag-method">
        方法：<code>{{ dag.method }}</code>
      </span>
    </div>

    <div v-if="dag.sample_size > 0 && dag.sample_size < 200" class="warning-hint">
      ⚠ 样本量 {{ dag.sample_size }} &lt; 200，结果属探索性而非绝对结论
    </div>

    <div class="dag-body">
      <div ref="containerRef" class="network-container"></div>

      <div v-if="loading || rendering" class="dag-state loading">
        <S4jLoading :text="rendering ? '正在加载因果图谱引擎…' : '加载中…'" />
      </div>
      <div v-else-if="error" class="dag-state error">{{ error }}</div>
      <S4jEmptyState v-else-if="!dag.nodes?.length" class="dag-state empty" icon="" title="暂无因果结构数据" description="运行结构学习或选择事故后，此处将展示因果图谱。" />

      <aside v-if="selectedNode" class="node-detail" aria-live="polite">
        <h4>{{ selectedNode.label }}</h4>
        <dl>
          <div><dt>节点 ID</dt><dd>{{ selectedNode.id }}</dd></div>
          <div><dt>入度</dt><dd>{{ selectedNode.inDegree }}</dd></div>
          <div><dt>出度</dt><dd>{{ selectedNode.outDegree }}</dd></div>
          <div><dt>关联边数</dt><dd>{{ selectedNode.edges.length }}</dd></div>
          <div v-if="selectedNode.posterior != null">
            <dt>后验概率</dt>
            <dd>{{ formatProbability(selectedNode.posterior) }}</dd>
          </div>
        </dl>
        <div v-if="selectedNode.edges.length" class="node-edges">
          <span class="edges-title">连接边：</span>
          <ul>
            <li v-for="(edge, idx) in selectedNode.edges" :key="idx">
              {{ edge.from }} → {{ edge.to }}
              <small v-if="edge.type">（{{ edge.type }}）</small>
            </li>
          </ul>
        </div>
      </aside>
    </div>

    <div v-if="dag.limitations?.length" class="dag-limitations">
      <strong>局限说明：</strong>
      <ul>
        <li v-for="(item, idx) in dag.limitations" :key="idx">{{ item }}</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.causal-dag-viewer {
  display: flex;
  flex-direction: column;
  gap: var(--s4j-space-3);
  padding: var(--s4j-space-4);
  border-radius: var(--s4j-radius-lg);
  border: 1px solid var(--s4j-border);
  background: var(--s4j-surface);
  color: var(--s4j-text-primary);
}

.dag-header {
  display: flex;
  align-items: center;
  gap: var(--s4j-space-3);
  flex-wrap: wrap;
}

.dag-header h3 {
  margin: 0;
  font-size: var(--s4j-text-lg);
  color: var(--s4j-text-primary);
}

.source-badge {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  font-size:var(--s4j-text-sm);
  font-weight: 600;
  letter-spacing: 0.3px;
  line-height: 1.4;
}

.source-badge.expert-prior {
  background: color-mix(in srgb, var(--s4j-info) 16%, transparent);
  color: var(--s4j-text-soft);
  border: 1px solid color-mix(in srgb, var(--s4j-info) 32%, transparent);
}

.source-badge.data-driven {
  background: color-mix(in srgb, var(--risk-high) 16%, transparent);
  color: var(--risk-medium);
  border: 1px solid color-mix(in srgb, var(--risk-high) 32%, transparent);
}

.dag-method {
  font-size: var(--s4j-font-assist);
  color: var(--s4j-text-secondary);
}

.dag-method code {
  padding: 2px 6px;
  border-radius: var(--s4j-radius-sm);
  background: var(--s4j-surface-elevated);
  color: var(--s4j-accent);
  font-family: var(--s4j-font-mono);
}

.warning-hint {
  padding: 8px 12px;
  border-radius: var(--s4j-radius-md);
  background: color-mix(in srgb, var(--risk-medium) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--risk-medium) 32%, transparent);
  color: var(--risk-medium);
  font-size: var(--s4j-font-assist);
  line-height: 1.5;
}

.dag-body {
  position: relative;
  display: flex;
  gap: var(--s4j-space-3);
  min-height: 360px;
}

.network-container {
  flex: 1;
  min-height: 360px;
  min-width: 0;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-md);
  background: radial-gradient(circle at 50% 45%, var(--s4j-accent-bg), transparent 46%),
    var(--s4j-surface-muted);
}

.dag-state {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--s4j-space-2);
  z-index: 2;
  border-radius: var(--s4j-radius-md);
  background: color-mix(in srgb, var(--s4j-bg) 60%, transparent);
  color: var(--s4j-text-secondary);
  font-size: var(--s4j-font-assist);
  pointer-events: none;
}

.dag-state.error {
  color: var(--risk-high);
}

.dag-state.empty {
  color: var(--s4j-text-muted);
  border: 1px dashed var(--s4j-border);
  background: var(--s4j-surface-overlay);
}

.node-detail {
  width: 280px;
  max-height: 360px;
  overflow: auto;
  padding: var(--s4j-space-3);
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-md);
  background: var(--s4j-surface-elevated);
  color: var(--s4j-text-primary);
  font-size: var(--s4j-font-assist);
  flex-shrink: 0;
}

.node-detail h4 {
  margin: 0 0 var(--s4j-space-2);
  font-size:var(--s4j-text-md);
  color: var(--s4j-text-primary);
  word-break: break-all;
}

.node-detail dl {
  margin: 0;
}

.node-detail dl > div {
  display: grid;
  grid-template-columns: 80px 1fr;
  gap: var(--s4j-space-2);
  margin-top: 6px;
}

.node-detail dt {
  color: var(--s4j-text-secondary);
}

.node-detail dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.node-edges {
  margin-top: var(--s4j-space-3);
  border-top: 1px solid var(--s4j-border);
  padding-top: var(--s4j-space-2);
}

.edges-title {
  color: var(--s4j-text-secondary);
}

.node-edges ul {
  margin: 6px 0 0;
  padding-left: 18px;
}

.node-edges li {
  margin-top: 4px;
  color: var(--s4j-text-primary);
}

.node-edges small {
  color: var(--s4j-text-muted);
}

.dag-limitations {
  padding: var(--s4j-space-3);
  border-radius: var(--s4j-radius-md);
  background: var(--s4j-surface-muted);
  border: 1px solid var(--s4j-border);
  font-size: var(--s4j-font-assist);
  color: var(--s4j-text-secondary);
  line-height: 1.5;
}

.dag-limitations strong {
  color: var(--s4j-text-primary);
}

.dag-limitations ul {
  margin: 6px 0 0;
  padding-left: 20px;
}

.dag-limitations li {
  margin-top: 4px;
}

@media (max-width: 1080px) {
  .dag-body {
    flex-direction: column;
  }
  .node-detail {
    width: 100%;
    max-height: 240px;
  }
}
</style>
