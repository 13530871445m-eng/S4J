<template>
  <section class="accimap-chain">
    <article v-for="layer in layers" :key="layer.id || layer.name" data-testid="accimap-layer" class="accimap-chain__layer">
      <h4>{{ layer.levelLabel || layer.name || layer.label || layer.levelId || layer.id }}</h4>
      <ul v-if="visibleNodes(layer).length">
        <li v-for="(node, index) in visibleNodes(layer)" :key="node.id || node.label || index">
          <strong>{{ node.label || node.name || node.text }}</strong>
          <span>证据类型：{{ node.evidenceKind || node.evidence?.kind || '案例证据' }}</span>
          <span>案例覆盖率：{{ node.confidence }}</span>
          <span>支持案例：{{ caseIds(node).join('、') || '无' }}</span>
        </li>
      </ul>
      <p v-else>该层暂无充分案例证据</p>
    </article>
  </section>
</template>

<script setup>
const props = defineProps({ layers: { type: Array, default: () => [] }, nodeDisplayThreshold: { type: Number, default: 0 } })

function visibleNodes(layer) {
  return (layer?.nodes || []).filter((node) => Number(node?.confidence ?? 0) >= props.nodeDisplayThreshold)
}

function caseIds(node) {
  return node.supportingCaseIds || node.caseIds || node.evidence?.supportingCaseIds || []
}
</script>

<style scoped>
.accimap-chain { display: grid; gap: 8px; }.accimap-chain__layer { padding: 11px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: color-mix(in srgb, var(--s4j-surface) 45%, transparent); }.accimap-chain__layer h4 { margin: 0 0 8px; color: var(--s4j-text-soft); font-size:var(--s4j-text-md); }.accimap-chain__layer ul { display: grid; gap: 7px; margin: 0; padding: 0; list-style: none; }.accimap-chain__layer li { display: grid; grid-template-columns: minmax(150px,1.4fr) repeat(3,minmax(110px,1fr)); gap: 7px 12px; padding: 9px; border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); }.accimap-chain__layer li strong { color: var(--s4j-text-primary); font-size:var(--s4j-text-base); line-height: 1.5; }.accimap-chain__layer li span { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); line-height: 1.5; overflow-wrap: anywhere; }.accimap-chain__layer > p { margin: 0; padding: 8px; border: 1px dashed var(--s4j-border-strong); border-radius: var(--s4j-radius-control); color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); text-align: center; }
@media (max-width: 1080px) { .accimap-chain__layer li { grid-template-columns: 1fr 1fr; } }
@media (max-width: 720px) { .accimap-chain__layer li { grid-template-columns: 1fr; } }
</style>
