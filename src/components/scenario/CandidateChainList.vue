<template>
  <section class="candidate-chain-list">
    <header v-if="candidates.length" class="candidate-chain-list__heading">
      <div><span>分析结果</span><h3>案例证据与可追溯依据</h3></div>
      <strong>{{ candidates.length }} 条候选链</strong>
    </header>
    <div v-else class="candidate-chain-list__empty">
      <strong>尚未生成候选证据链</strong>
      <p>系统只展示能够回到案例字段的节点；证据不足时不会补造致因节点。</p>
    </div>
    <S4jPanel v-for="(candidate, index) in candidates" :key="candidate.id || index" class="candidate-chain-list__item">
      <template #title>
        <span>候选 {{ candidate.rank || index + 1 }}</span>
        <h3>证据链 {{ candidate.rank || index + 1 }}</h3>
      </template>
      <template #tools><strong>案例匹配度：{{ candidate.confidence ?? '未计算' }}</strong></template>
      <p v-if="candidate.fallback || candidate.isFallback" class="candidate-chain-list__notice">当前结果为案例证据不足时的保守回退结果。</p>
      <p class="candidate-chain-list__meta">支持案例数：{{ supportingCaseCount(candidate) }}</p>
      <div class="candidate-chain-list__case-actions">
        <span>支持事故</span>
        <template v-if="supportingCaseIds(candidate).length">
          <button
            v-for="caseId in supportingCaseIds(candidate)"
            :key="caseId"
            :data-open-accident="caseId"
            type="button"
            @click="emit('open-accident', String(caseId))"
          >查看事故 {{ caseId }}</button>
        </template>
        <small v-else>暂无可回挂事故</small>
      </div>
      <AccimapWaterfall :layers="waterfallLayers(candidate)" :node-display-threshold="nodeDisplayThreshold" />
    </S4jPanel>
  </section>
</template>

<script setup>
import AccimapWaterfall from '@/components/analysis/AccimapWaterfall.vue'
import S4jPanel from '@/components/ui/S4jPanel.vue'

defineProps({ candidates: { type: Array, default: () => [] }, nodeDisplayThreshold: { type: Number, default: 0 } })
const emit = defineEmits(['open-accident'])

function supportingCaseIds(candidate) {
  const values = [candidate?.supportingCaseIds, candidate?.support?.matchedCaseIds, candidate?.caseIds]
  return values.find((item) => Array.isArray(item) && item.length > 0) || []
}

function supportingCaseCount(candidate) {
  return candidate.caseCount
    ?? candidate.support?.matchedCaseCount
    ?? supportingCaseIds(candidate).length
    ?? 0
}

function waterfallLayers(candidate) {
  const layers = candidate.layers || candidate.chain?.layers || []
  return layers.map((layer, index) => ({
    ...layer,
    id: layer.id || `scenario-layer-${layer.levelId || index + 1}`,
    levelLabel: layer.levelLabel || layer.name || layer.label || `层级 ${index + 1}`,
    dataStatus: layer.dataStatus || (layer.nodes?.length ? 'available' : 'insufficient')
  }))
}
</script>

<style scoped>
.candidate-chain-list { padding: 14px; }.candidate-chain-list__heading { display: flex; align-items: center; justify-content: space-between; gap: 14px; }.candidate-chain-list__heading { margin-bottom: 12px; }.candidate-chain-list__heading span,.candidate-chain-list__item span { color: var(--s4j-accent-hover); font-size:var(--s4j-text-base); }.candidate-chain-list__heading h3,.candidate-chain-list__item h3 { margin: 3px 0 0; font-size:var(--s4j-text-lg); }.candidate-chain-list__heading > strong,.candidate-chain-list__item > header strong { color: var(--s4j-accent-soft); font-size:var(--s4j-text-base); }
.candidate-chain-list__empty { min-height: 220px; display: grid; place-content: center; gap: 7px; text-align: center; }.candidate-chain-list__empty strong { font-size:var(--s4j-text-lg); }.candidate-chain-list__empty p { max-width: 520px; margin: 0; color: var(--s4j-text-secondary); font-size:var(--s4j-text-md); line-height: 1.65; }
.candidate-chain-list__item + .candidate-chain-list__item { margin-top: 12px; }.candidate-chain-list__notice { margin: 10px 0; padding: 8px 10px; border-left: 3px solid var(--risk-medium); background: color-mix(in srgb, var(--risk-medium) 8%, transparent); color: var(--risk-medium); font-size:var(--s4j-text-base); line-height: 1.55; }.candidate-chain-list__meta { margin: 9px 0; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); }.candidate-chain-list__case-actions { display:flex; flex-wrap:wrap; align-items:center; gap:7px; margin:9px 0 12px; }.candidate-chain-list__case-actions > span { color:var(--s4j-accent-hover); font-size:var(--s4j-text-base); }.candidate-chain-list__case-actions button { min-height:40px; padding:0 9px; border:1px solid color-mix(in srgb, var(--s4j-accent) 38%, transparent); border-radius:var(--s4j-radius-control); color:var(--s4j-accent-soft); background:var(--s4j-accent-bg); font-size:var(--s4j-text-base); cursor:pointer; }.candidate-chain-list__case-actions button:hover,.candidate-chain-list__case-actions button:focus-visible { border-color:var(--s4j-accent-soft); outline:3px solid color-mix(in srgb, var(--s4j-accent) 18%, transparent); outline-offset:1px; }.candidate-chain-list__case-actions small { color:var(--s4j-text-secondary); font-size:var(--s4j-text-base); }
</style>
