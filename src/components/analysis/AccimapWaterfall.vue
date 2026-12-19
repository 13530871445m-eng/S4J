<script setup>
import { computed, onUnmounted, ref, watch } from 'vue'

const props = defineProps({
  layers: { type: Array, default: () => [] },
  selectedNodeId: { type: [String, Number], default: null },
  nodeDisplayThreshold: { type: Number, default: 0 },
  // v1.2（U4）：紧凑模式由父组件按容器宽度决定，替代媒体查询
  compact: { type: Boolean, default: false }
})

const emit = defineEmits(['select-node'])

const orderedLayers = computed(() => props.layers || [])

function visibleNodes(layer) {
  return (layer?.nodes || []).filter((node) => Number(node?.confidence ?? 0) >= props.nodeDisplayThreshold)
}

function evidenceRefs(node) {
  const refs = node?.evidenceRefs || node?.evidence?.refs || node?.evidence?.sourceRefs || []
  return Array.isArray(refs) ? refs : [refs].filter(Boolean)
}

function caseIds(node) {
  const ids = node?.caseIds || node?.supportingCaseIds || node?.evidence?.supportingCaseIds || []
  return Array.isArray(ids) ? ids : [ids].filter(Boolean)
}

function statusText(status) {
  return {
    available: '证据可用',
    partial: '证据部分可用',
    insufficient: '证据不足'
  }[status] || '状态未说明'
}

function validationText(status) {
  return {
    qualified: '已通过验证',
    research: '研究状态',
    insufficient: '证据不足',
    pending: '待验证'
  }[status] || String(status || '未说明')
}

function selectNode(node) {
  emit('select-node', node)
}

// 2.2：全屏查看宽图，Esc 关闭
const fullscreen = ref(false)
function prefersVerticalLayout() {
  if (props.compact) return true
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 720px)').matches
}

const layoutMode = ref(prefersVerticalLayout() ? 'vertical' : 'horizontal')
const closedLayers = ref({})

watch(() => props.compact, (compact) => {
  if (!fullscreen.value) layoutMode.value = compact ? 'vertical' : 'horizontal'
})

watch(fullscreen, (open) => {
  if (open) layoutMode.value = 'horizontal'
})

function layerKey(layer, index) {
  return String(layer?.id || layer?.levelId || index)
}

function layerExpanded(layer, index) {
  if (layoutMode.value !== 'vertical') return true
  return !closedLayers.value[layerKey(layer, index)]
}

function toggleLayer(layer, index) {
  const key = layerKey(layer, index)
  closedLayers.value = { ...closedLayers.value, [key]: !closedLayers.value[key] }
}

function setLayout(mode) {
  layoutMode.value = mode
}

function onFullscreenKeydown(event) {
  if (event.key === 'Escape') fullscreen.value = false
}

watch(fullscreen, (open) => {
  if (typeof window === 'undefined') return
  if (open) window.addEventListener('keydown', onFullscreenKeydown)
  else window.removeEventListener('keydown', onFullscreenKeydown)
})

onUnmounted(() => {
  if (typeof window !== 'undefined') window.removeEventListener('keydown', onFullscreenKeydown)
})
</script>

<template>
  <section class="accimap-waterfall" :class="{ 'accimap-waterfall--compact': compact, 'accimap-waterfall--fullscreen': fullscreen, 'accimap-waterfall--vertical': layoutMode === 'vertical' && !fullscreen }" aria-label="AcciMap 六层瀑布链路">
    <header class="waterfall-header">
      <div>
        <span class="eyebrow">系统性致因 · 证据回溯</span>
        <h3>AcciMap 六层溯源链</h3>
      </div>
      <div class="waterfall-header__tools">
        <span>仅展示可回溯节点，缺失层不补造证据</span>
        <button type="button" class="waterfall-fullscreen-toggle" :aria-pressed="layoutMode === 'vertical'" @click="setLayout(layoutMode === 'vertical' ? 'horizontal' : 'vertical')">{{ layoutMode === 'vertical' ? '横向瀑布' : '纵向层级' }}</button>
        <button type="button" class="waterfall-fullscreen-toggle" @click="fullscreen = !fullscreen">{{ fullscreen ? '退出全屏' : '全屏查看' }}</button>
      </div>
    </header>

    <div class="waterfall-scroll-wrap">
      <div class="waterfall-scroll">
      <div class="waterfall-track">
        <template v-for="(layer, index) in orderedLayers" :key="layer.id || layer.levelId || index">
          <article
            :data-accimap-layer="layer.levelId"
            class="waterfall-layer"
            :style="{ '--layer-color': layer.color || 'var(--s4j-accent)' }"
          >
            <header class="layer-header">
              <div>
                <span>第 {{ layer.levelId || index + 1 }} 层</span>
                <h4>{{ layer.levelLabel || layer.levelName || layer.label || `层级 ${index + 1}` }}</h4>
              </div>
              <small>{{ statusText(layer.dataStatus) }}</small>
            </header>
            <button v-if="layoutMode === 'vertical' && !fullscreen" type="button" class="layer-fold" @click="toggleLayer(layer, index)">{{ layerExpanded(layer, index) ? '收起本层' : '展开本层' }}</button>

            <div v-if="layerExpanded(layer, index) && visibleNodes(layer).length" class="layer-nodes">
              <button
                v-for="(node, nodeIndex) in visibleNodes(layer)"
                :key="node.id || node.label || nodeIndex"
                :data-node-id="node.id"
                :class="['evidence-node', { selected: String(selectedNodeId) === String(node.id) }]"
                type="button"
                @click="selectNode(node)"
              >
                <strong>{{ node.label || node.name || node.text || '未命名节点' }}</strong>
                <span>证据引用：{{ evidenceRefs(node).join('、') || '未登记' }}</span>
                <span>来源字段：{{ node.sourceField || node.evidence?.sourceField || '未登记' }}</span>
                <span>支持案例：{{ caseIds(node).join('、') || '未登记' }}</span>
                <span>案例覆盖率：{{ node.confidence ?? '未计算' }}</span>
                <span>验证状态：{{ validationText(node.validationStatus) }}</span>
              </button>
            </div>
            <p v-else-if="layerExpanded(layer, index)" class="layer-empty">该层暂无充分案例证据</p>
          </article>

          <div v-if="index < orderedLayers.length - 1" class="waterfall-arrow" aria-hidden="true">→</div>
        </template>
      </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.accimap-waterfall { padding: 14px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); background: color-mix(in srgb, var(--s4j-bg) 28%, transparent); color: var(--s4j-text-primary, var(--s4j-text-primary)); }
.waterfall-header { display:flex; align-items:flex-end; justify-content:space-between; gap:16px; margin-bottom:12px; }.waterfall-header h3 { margin:3px 0 0; font-size:var(--s4j-text-lg); }.waterfall-header__tools { display:flex; align-items:center; gap:10px; }.waterfall-header__tools>span { color:var(--s4j-text-secondary, var(--s4j-text-soft)); font-size:var(--s4j-text-sm); }.eyebrow { color:var(--s4j-accent-soft); font-size:var(--s4j-text-xs); }
.waterfall-fullscreen-toggle { flex:0 0 auto; min-height:40px; padding:0 12px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); background:var(--s4j-surface-overlay-strong); color:var(--s4j-text-primary); font-size:var(--s4j-text-base); cursor:pointer; }.waterfall-fullscreen-toggle:hover,.waterfall-fullscreen-toggle:focus-visible { border-color:var(--s4j-border-hover); }
/* 2.2：横滚容器 + 右侧阴影提示可滚动 */
.waterfall-scroll-wrap { position:relative; }.waterfall-scroll-wrap::after { content:''; position:absolute; top:0; right:0; bottom:8px; width:26px; background:linear-gradient(90deg, transparent, var(--s4j-scrim)); pointer-events:none; }
.waterfall-scroll { overflow-x:auto; padding-bottom:6px; }.waterfall-track { min-width:1500px; display:grid; grid-template-columns:repeat(6,minmax(205px,1fr)); align-items:stretch; gap:8px; }.waterfall-layer { min-width:0; display:flex; flex-direction:column; border:1px solid color-mix(in srgb, var(--layer-color) 55%, transparent); border-radius:var(--s4j-radius-control); background:linear-gradient(180deg, color-mix(in srgb, var(--layer-color) 13%, transparent), color-mix(in srgb, var(--s4j-surface) 72%, transparent)); }.layer-header { min-height:76px; display:flex; align-items:flex-start; justify-content:space-between; gap:8px; padding:11px; border-bottom:1px solid var(--s4j-border); }.layer-header>div { min-width:0; }.layer-header span { color:var(--layer-color); font-size:var(--s4j-text-xs); }.layer-header h4 { margin:3px 0 0; color:var(--s4j-text-primary); font-size:var(--s4j-text-md); line-height:1.45; }.layer-header small { flex:0 0 auto; color:var(--layer-color); font-size:var(--s4j-text-xs); white-space:nowrap; }.layer-nodes { display:grid; gap:7px; padding:9px; }.evidence-node { min-width:0; display:grid; gap:4px; padding:9px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); color:var(--s4j-text-soft); background:var(--s4j-surface-overlay); text-align:left; cursor:pointer; }.evidence-node:hover,.evidence-node:focus-visible,.evidence-node.selected { border-color:var(--layer-color); outline:none; background:var(--s4j-surface-overlay-strong); box-shadow:0 0 0 2px color-mix(in srgb, var(--layer-color) 25%, transparent); }.evidence-node strong { overflow-wrap:anywhere; color:var(--s4j-text-primary); font-size:var(--s4j-text-base); line-height:1.45; }.evidence-node span { overflow-wrap:anywhere; color:var(--s4j-text-secondary, var(--s4j-text-soft)); font-size:var(--s4j-text-xs); line-height:1.45; }.layer-empty { min-height:102px; display:grid; place-items:center; margin:0; padding:11px; color:var(--s4j-text-secondary); font-size:var(--s4j-text-sm); line-height:1.6; text-align:center; }.waterfall-arrow { display:grid; place-items:center; align-self:center; color:var(--s4j-accent-soft); font-size:var(--s4j-text-2xl); font-weight:700; }
/* v1.2（U4）：紧凑模式由 prop 控制，替代 @media（媒体查询响应视口，640px 抽屉在宽屏永不触发） */
.accimap-waterfall--compact .waterfall-header { display:block; }
.accimap-waterfall--compact .waterfall-header>span { display:block; margin-top:7px; }
.accimap-waterfall--compact .waterfall-track { min-width:1180px; grid-template-columns:repeat(6,minmax(160px,1fr)); gap:6px; }
.accimap-waterfall--compact .layer-header { min-height:64px; padding:9px; }
.accimap-waterfall--compact .layer-header h4 { font-size:var(--s4j-text-base); }
.accimap-waterfall--compact .evidence-node { padding:7px; }
.accimap-waterfall--compact .evidence-node strong { font-size:var(--s4j-text-sm); }
.accimap-waterfall--compact .evidence-node span { font-size:var(--s4j-text-xs); }
.accimap-waterfall--compact .waterfall-arrow { font-size:var(--s4j-text-2xl); }
/* 2.2：全屏模式铺满视口，长链路不再需要缩在小容器里横滚 */
.accimap-waterfall--fullscreen { position:fixed; inset:14px; z-index:var(--z-index-modal); overflow:auto; border-radius:var(--s4j-radius-md); background:var(--s4j-surface); box-shadow:var(--s4j-shadow-panel); }
.accimap-waterfall--fullscreen .waterfall-scroll-wrap::after { display:none; }
.accimap-waterfall--vertical .waterfall-track { min-width:0; grid-template-columns:1fr; }
.accimap-waterfall--vertical .waterfall-scroll { overflow-x:hidden; }
.accimap-waterfall--vertical .waterfall-arrow { transform:rotate(90deg); }
.layer-fold { min-height:40px; margin:8px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); background:var(--s4j-surface-overlay); color:var(--s4j-text-primary); cursor:pointer; }
</style>
