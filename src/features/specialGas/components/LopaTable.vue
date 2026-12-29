<script setup>
defineProps({ result: { type: Object, default: () => ({}) }, canWrite: { type: Boolean, default: false } })
defineEmits(['promote'])
</script>
<template>
  <section class="lopa-table">
    <h3>LOPA</h3>
    <p v-if="result.status === 'data-insufficient'" class="insufficient">不可定量：{{ result.missing?.join?.('、') || '缺少启动事件频率或独立保护层数据' }}</p>
    <p v-else-if="result.status === 'invalid-independence'" class="invalid" role="alert">独立性无效：共因冲突，拒绝折减。缓解后频率不可用。</p>
    <template v-else>
      <div>启动事件频率：{{ result.initiatingFrequencyPerYear ?? '—' }} /年</div>
      <div>修正后频率：{{ result.modifiedFrequencyPerYear ?? '—' }} /年</div>
      <div>缓解后频率：{{ result.mitigatedFrequencyPerYear ?? '—' }} /年</div>
    </template>
    <div v-for="layer in result.ipls || []" :key="layer.id" class="layer">{{ layer.id }} · PFD {{ layer.pfd }} · 独立组 {{ layer.independentGroup }}</div>
    <div v-for="(gap, index) in result.independenceViolations || []" :key="gap.group || index" class="invalid">共因组 {{ gap.group }}：{{ (gap.layerIds || []).join('、') }}</div>
    <button v-if="canWrite" type="button" @click="$emit('promote', { findingKind: 'lopa-gap', findingRef: result.independenceViolations?.[0]?.group || 'lopa', title: 'LOPA 缺口' })">转台账</button>
  </section>
</template>
<style scoped>
.lopa-table { display:grid; gap:10px; } h3 { margin:0; font-size:var(--s4j-text-lg); }
.insufficient, .invalid { margin:0; padding:12px; border-radius:var(--s4j-radius-card); font-size:var(--s4j-text-md); }
.insufficient { color:var(--risk-medium); border:1px solid color-mix(in srgb, var(--risk-medium) 30%, transparent); background:color-mix(in srgb, var(--risk-medium) 10%, transparent); }
.invalid { color:var(--risk-high); border:1px solid color-mix(in srgb, var(--risk-high) 40%, transparent); background:color-mix(in srgb, var(--risk-high) 12%, transparent); }
.layer { padding:9px; border-bottom:1px solid var(--s4j-border); font-size:var(--s4j-text-md); font-variant-numeric:tabular-nums; }
button { min-height:44px; padding:0 10px; }
</style>
