<script setup>
import { computed } from 'vue'

const props = defineProps({ series: { type: Array, default: () => [] }, thresholds: { type: Array, default: () => [] }, maxPoints: { type: Number, default: 600 } })

function downsample(series, thresholds, maxPoints) {
  if (series.length <= maxPoints) return series
  const keep = new Set([0, series.length - 1])
  for (const threshold of thresholds) {
    const value = Number(threshold.valuePpm)
    for (let index = 1; index < series.length; index += 1) {
      const before = Number(series[index - 1].roomPpm || 0)
      const current = Number(series[index].roomPpm || 0)
      if ((before < value && current >= value) || (before >= value && current < value)) { keep.add(index - 1); keep.add(index); break }
    }
  }
  const stride = (series.length - 1) / Math.max(1, maxPoints - keep.size)
  for (let index = 1; keep.size < maxPoints - 1 && index < series.length - 1; index += 1) keep.add(Math.round(index * stride))
  return [...keep].sort((a, b) => a - b).slice(0, maxPoints).map((index) => series[index])
}

const points = computed(() => downsample(props.series, props.thresholds, Math.max(2, props.maxPoints)))
function polyline(field) {
  if (!points.value.length) return ''
  const values = points.value.map((item) => Number(item[field] || 0))
  const max = Math.max(1, ...values, ...props.thresholds.map((item) => Number(item.valuePpm) || 0))
  const width = Math.max(1, points.value.length - 1)
  return values.map((value, index) => `${(index / width) * 100},${100 - (value / max) * 90}`).join(' ')
}
</script>

<template>
  <section class="concentration-chart" aria-labelledby="concentration-chart-title">
    <h3 id="concentration-chart-title">浓度曲线（ppm）</h3>
    <p v-if="!series.length" class="empty">暂无浓度数据，完成服务端分析后显示。</p>
    <svg v-else viewBox="0 0 100 100" preserveAspectRatio="none" :data-point-count="points.length" role="img" aria-label="气柜和房间浓度曲线"><polyline :points="polyline('cabinetPpm')" class="cabinet" /><polyline :points="polyline('roomPpm')" class="room" /></svg>
    <div class="legend"><span><i class="cabinet-dot" />气柜 ppm</span><span><i class="room-dot" />房间 ppm</span><span v-for="threshold in thresholds" :key="threshold.id">{{ threshold.id }}: {{ threshold.valuePpm }} ppm</span></div>
  </section>
</template>

<style scoped>
.concentration-chart { display: grid; gap: 10px; } h3 { margin: 0; font-size:var(--s4j-text-lg); } svg { width: 100%; height: 220px; overflow: visible; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); } polyline { fill: none; stroke-width: 1.4; vector-effect: non-scaling-stroke; } .cabinet { stroke: var(--s4j-accent-soft); } .room { stroke: var(--s4j-text-soft); } .empty { color: var(--s4j-text-secondary); font-size:var(--s4j-text-md); } .legend { display: flex; flex-wrap: wrap; gap: 10px 16px; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); } .legend span { display: inline-flex; align-items: center; gap: 5px; } i { width: 8px; height: 8px; border-radius: 50%; display: inline-block; } .cabinet-dot { background: var(--s4j-accent-soft); } .room-dot { background: var(--s4j-text-soft); }
</style>

