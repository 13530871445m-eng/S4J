<script setup>
import { computed } from 'vue'
import { STATUS_LABELS, displayLabel } from '@/config/workbenchDisplayText.js'
const props = defineProps({ run: { type: Object, default: () => ({}) } })
const result = computed(() => props.run?.result || {})
const concentration = computed(() => result.value.concentration || {})
const peakPpm = computed(() => Math.max(0, ...(concentration.value.roomPpm || [])))
const released = computed(() => (concentration.value.releasedMassKg || []).at(-1) ?? 0)
const residual = computed(() => Math.max(0, ...(concentration.value.massBalanceResidualKg || [0]).map((value) => Math.abs(Number(value)))))
function statusText(value) { return displayLabel(STATUS_LABELS, value, '未说明') }
</script>

<template>
  <section class="result-summary" aria-labelledby="result-summary-title">
    <h2 id="result-summary-title">结果摘要</h2>
    <div class="metrics"><div><span>质量流率</span><strong>{{ result.release?.massFlowKgS ?? '—' }} kg/s</strong></div><div><span>峰值房间浓度</span><strong>{{ peakPpm }} ppm</strong></div><div><span>累计释放量</span><strong>{{ released }} kg</strong></div><div><span>质量守恒残差</span><strong>{{ residual }} kg</strong></div></div>
    <p class="status">结果状态：{{ statusText(run.status) }}</p>
    <p class="boundary">研究级工程分析；数值不等同于现场验证结论。</p>
  </section>
</template>

<style scoped>
.result-summary { display: grid; gap: 12px; } h2 { margin: 0; font-size: var(--s4j-text-lg); } .metrics { display: grid; grid-template-columns: repeat(auto-fit,minmax(150px,1fr)); gap: 10px; } .metrics div { display: grid; gap: 5px; padding: 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); } .metrics span { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); } .metrics strong { font-size:var(--s4j-text-lg); } .status,.boundary { margin: 0; font-size:var(--s4j-text-md); } .boundary { color: var(--risk-medium); }
</style>
