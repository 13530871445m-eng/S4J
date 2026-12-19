<script setup>
defineProps({ result: { type: Object, default: () => ({}) } })
</script>
<template><section class="lopa-table"><h3>LOPA</h3><p v-if="result.status === 'data-insufficient'" class="insufficient">不可定量：{{ result.missing?.join?.('、') || '缺少启动事件频率或独立保护层数据' }}</p><template v-else><div>启动事件频率：{{ result.initiatingFrequencyPerYear ?? '—' }} /年</div><div>修正后频率：{{ result.modifiedFrequencyPerYear ?? '—' }} /年</div><div>缓解后频率：{{ result.mitigatedFrequencyPerYear ?? '—' }} /年</div></template><div v-for="layer in result.ipls || []" :key="layer.id" class="layer">{{ layer.id }} · PFD {{ layer.pfd }} · 独立组 {{ layer.independentGroup }}</div></section></template>
<style scoped>.lopa-table { display:grid; gap:10px; } h3 { margin:0; font-size:var(--s4j-text-lg); } .insufficient { margin:0; padding:12px; color:var(--risk-medium); border:1px solid color-mix(in srgb, var(--risk-medium) 30%, transparent); border-radius:var(--s4j-radius-card); background:color-mix(in srgb, var(--risk-medium) 10%, transparent); font-size:var(--s4j-text-md); } .layer { padding:9px; border-bottom:1px solid var(--s4j-border); font-size:var(--s4j-text-md); font-variant-numeric:tabular-nums; }</style>

