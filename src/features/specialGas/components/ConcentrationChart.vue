<script setup>
import { computed } from 'vue'

const props = defineProps({
  series: { type: Array, default: () => [] },
  thresholds: { type: Array, default: () => [] },
  maxPoints: { type: Number, default: 600 }
})

const CHART_WIDTH = 720
const CHART_HEIGHT = 280
const PAD_LEFT = 68
const PAD_RIGHT = 28
const PAD_TOP = 26
const PAD_BOTTOM = 44
const PLOT_WIDTH = CHART_WIDTH - PAD_LEFT - PAD_RIGHT
const PLOT_HEIGHT = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM

function thresholdValue(threshold) {
  const value = Number(threshold?.valuePpm ?? threshold?.thresholdPpm)
  return Number.isFinite(value) && value >= 0 ? value : null
}

function findPeakIndex(series, field) {
  let bestIndex = 0
  let bestValue = -Infinity
  for (let index = 0; index < series.length; index += 1) {
    const value = Number(series[index]?.[field] || 0)
    if (value > bestValue) {
      bestValue = value
      bestIndex = index
    }
  }
  return bestIndex
}

function downsample(series, thresholds, maxPoints) {
  if (series.length <= maxPoints) return series
  const keep = new Set([0, series.length - 1, findPeakIndex(series, 'cabinetPpm'), findPeakIndex(series, 'roomPpm')])
  for (const threshold of thresholds) {
    const value = thresholdValue(threshold)
    if (value == null) continue
    for (let index = 1; index < series.length; index += 1) {
      const before = Number(series[index - 1].roomPpm || 0)
      const current = Number(series[index].roomPpm || 0)
      if ((before < value && current >= value) || (before >= value && current < value)) {
        keep.add(index - 1)
        keep.add(index)
        break
      }
    }
  }
  const targetSlots = Math.max(1, maxPoints - keep.size)
  const stride = (series.length - 1) / targetSlots
  for (let step = 1; keep.size < maxPoints && step <= targetSlots; step += 1) {
    keep.add(Math.min(series.length - 1, Math.round(step * stride)))
  }
  return [...keep].sort((a, b) => a - b).slice(0, maxPoints).map((index) => series[index])
}

function niceCeil(rawMax) {
  if (!Number.isFinite(rawMax) || rawMax <= 0) return 10
  const magnitude = 10 ** Math.floor(Math.log10(rawMax))
  const normalized = rawMax / magnitude
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  return step * magnitude
}

function formatPpm(value) {
  const num = Number(value || 0)
  if (!Number.isFinite(num)) return '0'
  if (num >= 10000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`
  if (num >= 100) return num.toFixed(0)
  if (num >= 10) return num.toFixed(1).replace(/\.0$/, '')
  return num.toFixed(2).replace(/\.?0+$/, '') || '0'
}

function formatTime(seconds) {
  const num = Number(seconds || 0)
  if (!Number.isFinite(num)) return '0s'
  return `${Number.isInteger(num) ? num : num.toFixed(1)}s`
}

const points = computed(() => downsample(props.series, props.thresholds, Math.max(2, props.maxPoints)))

const normalizedThresholds = computed(() => (props.thresholds || [])
  .map((item, index) => {
    const value = thresholdValue(item)
    if (value == null) return null
    const label = item.label || item.name || item.id || `阈值 ${index + 1}`
    const rawCrossing = item.crossed === false
      ? null
      : (item.timeSeconds ?? item.exceededAtSeconds ?? item.crossingTimeSeconds ?? null)
    const exceededAtSeconds = rawCrossing != null && Number.isFinite(Number(rawCrossing))
      ? Number(rawCrossing)
      : null
    return {
      key: item.id || `${label}-${index}`,
      id: item.id || label,
      label,
      valuePpm: value,
      crossed: item.crossed,
      exceededAtSeconds
    }
  })
  .filter(Boolean))

const xBounds = computed(() => {
  const times = points.value.map((item, index) => {
    const value = Number(item?.timeSeconds)
    return Number.isFinite(value) ? value : index
  })
  const min = times.length ? Math.min(...times) : 0
  const max = times.length ? Math.max(...times) : 1
  return { min, max: max > min ? max : min + 1 }
})

const yMax = computed(() => {
  const rawMax = Math.max(
    1,
    ...points.value.map((item) => Math.max(Number(item.cabinetPpm || 0), Number(item.roomPpm || 0))),
    ...normalizedThresholds.value.map((item) => item.valuePpm)
  )
  return niceCeil(rawMax * 1.08)
})

function scaleX(timeSeconds, index) {
  const value = Number(timeSeconds)
  const t = Number.isFinite(value) ? value : index
  const ratio = (t - xBounds.value.min) / Math.max(1e-9, xBounds.value.max - xBounds.value.min)
  return PAD_LEFT + Math.min(1, Math.max(0, ratio)) * PLOT_WIDTH
}

function scaleY(ppm) {
  const value = Math.max(0, Number(ppm || 0))
  const ratio = Math.min(1, value / Math.max(1e-9, yMax.value))
  return PAD_TOP + PLOT_HEIGHT - ratio * PLOT_HEIGHT
}

function polyline(field) {
  if (!points.value.length) return ''
  return points.value
    .map((item, index) => `${scaleX(item.timeSeconds, index).toFixed(1)},${scaleY(item[field]).toFixed(1)}`)
    .join(' ')
}

const yTicks = computed(() => {
  const count = 4
  return Array.from({ length: count + 1 }, (_, index) => {
    const value = (yMax.value / count) * index
    return {
      value,
      label: formatPpm(value),
      y: scaleY(value)
    }
  })
})

const xTicks = computed(() => {
  const count = 5
  const span = xBounds.value.max - xBounds.value.min
  return Array.from({ length: count + 1 }, (_, index) => {
    const value = xBounds.value.min + (span / count) * index
    return {
      value,
      label: formatTime(value),
      x: PAD_LEFT + (PLOT_WIDTH / count) * index
    }
  })
})

const thresholdLines = computed(() => {
  const sorted = [...normalizedThresholds.value].sort((a, b) => b.valuePpm - a.valuePpm)
  let lastLabelY = -Infinity
  return sorted.map((item) => {
    const y = scaleY(item.valuePpm)
    let labelY = y - 5
    if (labelY < PAD_TOP + 12) labelY = y + 13
    if (Math.abs(labelY - lastLabelY) < 14) labelY = lastLabelY + 14
    lastLabelY = labelY
    return {
      ...item,
      y,
      labelY
    }
  })
})

function buildPeak(field, label) {
  if (!points.value.length) return null
  const idx = findPeakIndex(points.value, field)
  const item = points.value[idx]
  const value = Number(item?.[field] || 0)
  const timeSeconds = Number.isFinite(Number(item?.timeSeconds)) ? Number(item.timeSeconds) : idx
  const x = scaleX(timeSeconds, idx)
  const y = scaleY(value)
  const anchorRight = x > PAD_LEFT + PLOT_WIDTH * 0.68
  return {
    label,
    value,
    timeSeconds,
    x,
    y,
    textX: anchorRight ? x - 8 : x + 8,
    textAnchor: anchorRight ? 'end' : 'start',
    text: `${label} ${formatPpm(value)} ppm @ ${formatTime(timeSeconds)}`
  }
}

const peaks = computed(() => {
  const cabinet = buildPeak('cabinetPpm', '气柜峰值')
  const room = buildPeak('roomPpm', '房间峰值')
  if (cabinet && room && Math.abs(cabinet.y - room.y) < 18) {
    room.labelY = Math.min(PAD_TOP + PLOT_HEIGHT - 8, room.y + 18)
  }
  if (cabinet) cabinet.labelY = Math.max(PAD_TOP + 13, cabinet.y - 8)
  if (room && room.labelY == null) room.labelY = Math.max(PAD_TOP + 13, room.y - 8)
  return { cabinet, room }
})
</script>

<template>
  <section class="concentration-chart" aria-labelledby="concentration-chart-title">
    <header class="chart-header">
      <h3 id="concentration-chart-title">浓度曲线（ppm）</h3>
      <div v-if="series.length && peaks.cabinet && peaks.room" class="peak-summary">
        <span data-peak="cabinet">气柜峰值：<strong>{{ formatPpm(peaks.cabinet.value) }} ppm</strong>（{{ formatTime(peaks.cabinet.timeSeconds) }}）</span>
        <span data-peak="room">房间峰值：<strong>{{ formatPpm(peaks.room.value) }} ppm</strong>（{{ formatTime(peaks.room.timeSeconds) }}）</span>
      </div>
    </header>

    <p v-if="!series.length" class="empty">暂无浓度数据，完成服务端分析后显示。</p>
    <svg
      v-else
      :viewBox="`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`"
      :data-point-count="points.length"
      role="img"
      aria-label="气柜和房间浓度曲线"
    >
      <g class="grid-layer" aria-hidden="true">
        <line
          v-for="tick in yTicks"
          :key="`grid-y-${tick.value}`"
          :x1="PAD_LEFT"
          :x2="CHART_WIDTH - PAD_RIGHT"
          :y1="tick.y"
          :y2="tick.y"
          class="grid-line"
        />
      </g>

      <g class="axes-layer">
        <line :x1="PAD_LEFT" :x2="PAD_LEFT" :y1="PAD_TOP" :y2="PAD_TOP + PLOT_HEIGHT" class="axis-line" />
        <line :x1="PAD_LEFT" :x2="CHART_WIDTH - PAD_RIGHT" :y1="PAD_TOP + PLOT_HEIGHT" :y2="PAD_TOP + PLOT_HEIGHT" class="axis-line" />

        <g v-for="tick in yTicks" :key="`y-tick-${tick.value}`" class="axis-tick-y">
          <line :x1="PAD_LEFT - 5" :x2="PAD_LEFT" :y1="tick.y" :y2="tick.y" class="axis-line" />
          <text :x="PAD_LEFT - 9" :y="tick.y + 4" text-anchor="end" class="tick-label">{{ tick.label }}</text>
        </g>

        <g v-for="tick in xTicks" :key="`x-tick-${tick.value}`" class="axis-tick-x">
          <line :x1="tick.x" :x2="tick.x" :y1="PAD_TOP + PLOT_HEIGHT" :y2="PAD_TOP + PLOT_HEIGHT + 5" class="axis-line" />
          <text :x="tick.x" :y="PAD_TOP + PLOT_HEIGHT + 18" text-anchor="middle" class="tick-label">{{ tick.label }}</text>
        </g>

        <text :x="PAD_LEFT" :y="PAD_TOP - 10" class="axis-title">浓度 (ppm)</text>
        <text :x="PAD_LEFT + PLOT_WIDTH / 2" :y="CHART_HEIGHT - 6" text-anchor="middle" class="axis-title">时间 (s)</text>
      </g>

      <g class="thresholds-layer">
        <g v-for="item in thresholdLines" :key="item.key" :data-threshold-id="item.id">
          <line
            :x1="PAD_LEFT"
            :x2="CHART_WIDTH - PAD_RIGHT"
            :y1="item.y"
            :y2="item.y"
            stroke-dasharray="6 4"
            class="threshold-line"
          />
          <text :x="CHART_WIDTH - PAD_RIGHT - 4" :y="item.labelY" text-anchor="end" class="threshold-label">
            {{ item.label }}: {{ formatPpm(item.valuePpm) }} ppm
          </text>
        </g>
      </g>

      <g class="series-layer">
        <polyline :points="polyline('cabinetPpm')" class="cabinet" />
        <polyline :points="polyline('roomPpm')" class="room" />
      </g>

      <g class="peaks-layer">
        <template v-if="peaks.cabinet">
          <circle :cx="peaks.cabinet.x" :cy="peaks.cabinet.y" r="4" class="peak-dot peak-dot--cabinet" />
          <text :x="peaks.cabinet.textX" :y="peaks.cabinet.labelY" :text-anchor="peaks.cabinet.textAnchor" class="peak-label peak-label--cabinet">
            {{ peaks.cabinet.text }}
          </text>
        </template>
        <template v-if="peaks.room">
          <circle :cx="peaks.room.x" :cy="peaks.room.y" r="4" class="peak-dot peak-dot--room" />
          <text :x="peaks.room.textX" :y="peaks.room.labelY" :text-anchor="peaks.room.textAnchor" class="peak-label peak-label--room">
            {{ peaks.room.text }}
          </text>
        </template>
      </g>
    </svg>

    <div class="legend">
      <span><i class="swatch cabinet-dot" />气柜浓度 (ppm)</span>
      <span><i class="swatch room-dot" />房间浓度 (ppm)</span>
      <span v-for="threshold in normalizedThresholds" :key="threshold.key">
        <i class="swatch threshold-dot" />
        {{ threshold.label }}: {{ formatPpm(threshold.valuePpm) }} ppm
        <template v-if="threshold.exceededAtSeconds != null">（越阈 {{ formatTime(threshold.exceededAtSeconds) }}）</template>
      </span>
    </div>
  </section>
</template>

<style scoped>
.concentration-chart { display: grid; gap: 10px; }
.chart-header { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
h3 { margin: 0; font-size: var(--s4j-text-lg); }
.peak-summary { display: flex; flex-wrap: wrap; gap: 8px 16px; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.peak-summary strong { color: var(--s4j-text-primary); font-family: var(--s4j-font-mono); }
svg { width: 100%; height: auto; min-height: 220px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); }
.grid-line { stroke: var(--s4j-border); stroke-width: 1; opacity: 0.55; }
.axis-line { stroke: var(--s4j-border-strong); stroke-width: 1.2; }
.tick-label { fill: var(--s4j-text-secondary); font-family: var(--s4j-font-mono); font-size: 11px; }
.axis-title { fill: var(--s4j-text-muted); font-size: 11px; font-weight: 600; }
.threshold-line { stroke: var(--risk-high); stroke-width: 1.4; opacity: 0.85; }
.threshold-label { fill: var(--risk-high); font-family: var(--s4j-font-mono); font-size: 11px; font-weight: 600; }
polyline { fill: none; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
.cabinet { stroke: var(--s4j-accent); }
.room { stroke: var(--s4j-info); }
.peak-dot--cabinet { fill: var(--s4j-accent); stroke: var(--s4j-surface); stroke-width: 1.5; }
.peak-dot--room { fill: var(--s4j-info); stroke: var(--s4j-surface); stroke-width: 1.5; }
.peak-label { font-family: var(--s4j-font-mono); font-size: 11px; font-weight: 600; }
.peak-label--cabinet { fill: var(--s4j-accent-soft); }
.peak-label--room { fill: var(--s4j-info); }
.empty { color: var(--s4j-text-secondary); font-size: var(--s4j-text-md); }
.legend { display: flex; flex-wrap: wrap; gap: 10px 16px; color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.swatch { width: 14px; height: 3px; border-radius: 2px; display: inline-block; }
.cabinet-dot { background: var(--s4j-accent); }
.room-dot { background: var(--s4j-info); }
.threshold-dot { height: 0; border-top: 2px dashed var(--risk-high); }
</style>
