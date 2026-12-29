<script setup>
import { computed, ref } from 'vue'

const props = defineProps({
  series: { type: Array, default: () => [] },
  compareSeries: { type: Array, default: () => [] },
  thresholds: { type: Array, default: () => [] },
  events: { type: Array, default: () => [] },
  shutdownTimeSeconds: { type: Number, default: null },
  maxPoints: { type: Number, default: 600 }
})

const CHART_WIDTH = 720
const UPPER_HEIGHT = 250
const LOWER_HEIGHT = 110
const CHART_HEIGHT = UPPER_HEIGHT + LOWER_HEIGHT
const PAD_LEFT = 68
const PAD_RIGHT = 28
const PAD_TOP = 26
const PAD_BOTTOM = 28
const LOWER_TOP = UPPER_HEIGHT + 8
const PLOT_WIDTH = CHART_WIDTH - PAD_LEFT - PAD_RIGHT
const UPPER_PLOT_HEIGHT = UPPER_HEIGHT - PAD_TOP - PAD_BOTTOM
const LOWER_PLOT_HEIGHT = LOWER_HEIGHT - 36
const LOG_FLOOR = 0.1

const svgRef = ref(null)
const logScale = ref(false)
const hiddenThresholds = ref(new Set())
const hover = ref(null)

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

function displayPpm(value) {
  const num = Math.max(0, Number(value || 0))
  return logScale.value ? Math.max(LOG_FLOOR, num) : num
}

const points = computed(() => downsample(props.series, props.thresholds, Math.max(2, props.maxPoints)))
const comparePoints = computed(() => downsample(props.compareSeries, props.thresholds, Math.max(2, props.maxPoints)))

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

const visibleThresholds = computed(() => normalizedThresholds.value.filter((item) => !hiddenThresholds.value.has(item.key)))

function firstCrossingTime(series, field, threshold) {
  if (!series.length) return null
  const startValue = Number(series[0]?.[field] || 0)
  if (startValue >= threshold) return Number(series[0]?.timeSeconds || 0)
  for (let index = 1; index < series.length; index += 1) {
    const before = Number(series[index - 1]?.[field] || 0)
    const current = Number(series[index]?.[field] || 0)
    if (before < threshold && current >= threshold) {
      const t0 = Number(series[index - 1]?.timeSeconds || 0)
      const t1 = Number(series[index]?.timeSeconds || 0)
      const span = current - before
      const ratio = span === 0 ? 0 : (threshold - before) / span
      return t0 + (t1 - t0) * ratio
    }
  }
  return null
}

const xBounds = computed(() => {
  const source = [...points.value, ...comparePoints.value]
  const times = source.map((item, index) => {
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
    ...comparePoints.value.map((item) => Math.max(Number(item.cabinetPpm || 0), Number(item.roomPpm || 0))),
    ...visibleThresholds.value.map((item) => item.valuePpm)
  )
  return logScale.value ? Math.max(LOG_FLOOR * 10, rawMax) : niceCeil(rawMax * 1.08)
})

function scaleX(timeSeconds, index) {
  const value = Number(timeSeconds)
  const t = Number.isFinite(value) ? value : index
  const ratio = (t - xBounds.value.min) / Math.max(1e-9, xBounds.value.max - xBounds.value.min)
  return PAD_LEFT + Math.min(1, Math.max(0, ratio)) * PLOT_WIDTH
}

function scaleY(ppm) {
  const value = displayPpm(ppm)
  if (logScale.value) {
    const min = Math.log10(LOG_FLOOR)
    const max = Math.log10(Math.max(LOG_FLOOR * 10, yMax.value))
    const ratio = (Math.log10(value) - min) / Math.max(1e-9, max - min)
    return PAD_TOP + UPPER_PLOT_HEIGHT - Math.min(1, Math.max(0, ratio)) * UPPER_PLOT_HEIGHT
  }
  const ratio = Math.min(1, value / Math.max(1e-9, yMax.value))
  return PAD_TOP + UPPER_PLOT_HEIGHT - ratio * UPPER_PLOT_HEIGHT
}

function polyline(series, field) {
  if (!series.length) return ''
  return series
    .map((item, index) => `${scaleX(item.timeSeconds, index).toFixed(1)},${scaleY(item[field]).toFixed(1)}`)
    .join(' ')
}

const yTicks = computed(() => {
  if (logScale.value) {
    const ticks = [LOG_FLOOR, 1, 10, 100, 1000].filter((value) => value <= yMax.value * 1.01)
    return ticks.map((value) => ({ value, label: formatPpm(value), y: scaleY(value) }))
  }
  const count = 4
  return Array.from({ length: count + 1 }, (_, index) => {
    const value = (yMax.value / count) * index
    return { value, label: formatPpm(value), y: scaleY(value) }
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
  const sorted = [...visibleThresholds.value].sort((a, b) => b.valuePpm - a.valuePpm)
  let lastLabelY = -Infinity
  return sorted.map((item) => {
    const y = scaleY(item.valuePpm)
    let labelY = y - 5
    if (labelY < PAD_TOP + 12) labelY = y + 13
    if (Math.abs(labelY - lastLabelY) < 14) labelY = lastLabelY + 14
    lastLabelY = labelY
    return { ...item, y, labelY }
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
    room.labelY = Math.min(PAD_TOP + UPPER_PLOT_HEIGHT - 8, room.y + 18)
  }
  if (cabinet) cabinet.labelY = Math.max(PAD_TOP + 13, cabinet.y - 8)
  if (room && room.labelY == null) room.labelY = Math.max(PAD_TOP + 13, room.y - 8)
  return { cabinet, room }
})

const riskWindows = computed(() => visibleThresholds.value
  .map((item) => {
    const crossing = item.exceededAtSeconds
      ?? firstCrossingTime(points.value, 'cabinetPpm', item.valuePpm)
      ?? firstCrossingTime(points.value, 'roomPpm', item.valuePpm)
    if (crossing == null) return null
    return {
      key: item.key,
      x: scaleX(crossing),
      width: Math.max(0, scaleX(xBounds.value.max) - scaleX(crossing))
    }
  })
  .filter(Boolean))

const shutdownBand = computed(() => {
  const time = Number(props.shutdownTimeSeconds)
  if (!Number.isFinite(time)) return null
  return {
    x: scaleX(time),
    width: Math.max(0, scaleX(xBounds.value.max) - scaleX(time))
  }
})

const eventMarks = computed(() => (props.events || []).map((event, index) => ({
  key: `${event.kind}-${event.timeSeconds}-${index}`,
  kind: event.kind,
  timeSeconds: Number(event.timeSeconds || 0),
  x: scaleX(event.timeSeconds, index),
  y: LOWER_TOP + 18 + (index % 3) * 18
})))

const deltaRows = computed(() => {
  if (!comparePoints.value.length || !points.value.length) return []
  const peak = (series, field) => Math.max(0, ...series.map((item) => Number(item[field] || 0)))
  return [
    { label: '气柜峰值', a: peak(points.value, 'cabinetPpm'), b: peak(comparePoints.value, 'cabinetPpm') },
    { label: '房间峰值', a: peak(points.value, 'roomPpm'), b: peak(comparePoints.value, 'roomPpm') }
  ].map((row) => ({ ...row, delta: row.b - row.a }))
})

function toggleThreshold(key) {
  const next = new Set(hiddenThresholds.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  hiddenThresholds.value = next
}

function onMove(event) {
  const svg = svgRef.value
  if (!svg || !points.value.length) return
  const rect = svg.getBoundingClientRect()
  const x = ((event.clientX - rect.left) / Math.max(1, rect.width)) * CHART_WIDTH
  const ratio = Math.min(1, Math.max(0, (x - PAD_LEFT) / PLOT_WIDTH))
  const time = xBounds.value.min + ratio * (xBounds.value.max - xBounds.value.min)
  let nearest = points.value[0]
  let best = Infinity
  for (const item of points.value) {
    const delta = Math.abs(Number(item.timeSeconds || 0) - time)
    if (delta < best) {
      best = delta
      nearest = item
    }
  }
  hover.value = {
    x: scaleX(nearest.timeSeconds),
    timeSeconds: Number(nearest.timeSeconds || 0),
    cabinetPpm: Number(nearest.cabinetPpm || 0),
    roomPpm: Number(nearest.roomPpm || 0)
  }
}

function getSvgElement() {
  return svgRef.value
}

defineExpose({ getSvgElement })
</script>

<template>
  <section class="concentration-chart" aria-labelledby="concentration-chart-title">
    <header class="chart-header">
      <h3 id="concentration-chart-title">浓度与联锁双轨曲线</h3>
      <div class="chart-controls">
        <label class="toggle" for="chart-log-scale"><input id="chart-log-scale" type="checkbox" :checked="logScale" @change="logScale = $event.target.checked" />对数坐标</label>
        <label v-for="item in normalizedThresholds" :key="item.key" class="toggle" :for="`threshold-${item.key}`">
          <input :id="`threshold-${item.key}`" type="checkbox" :checked="!hiddenThresholds.has(item.key)" @change="toggleThreshold(item.key)" />
          {{ item.label }}
        </label>
      </div>
      <div v-if="series.length && peaks.cabinet && peaks.room" class="peak-summary">
        <span data-peak="cabinet">气柜峰值：<strong>{{ formatPpm(peaks.cabinet.value) }} ppm</strong>（{{ formatTime(peaks.cabinet.timeSeconds) }}）</span>
        <span data-peak="room">房间峰值：<strong>{{ formatPpm(peaks.room.value) }} ppm</strong>（{{ formatTime(peaks.room.timeSeconds) }}）</span>
      </div>
    </header>

    <p v-if="!series.length" class="empty">暂无浓度数据，完成服务端分析后显示。</p>
    <svg
      v-else
      ref="svgRef"
      :viewBox="`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`"
      :data-point-count="points.length"
      role="img"
      aria-label="气柜和房间浓度曲线"
      @mousemove="onMove"
      @mouseleave="hover = null"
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

      <g class="risk-layer">
        <rect
          v-for="window in riskWindows"
          :key="`risk-${window.key}`"
          :x="window.x"
          :y="PAD_TOP"
          :width="window.width"
          :height="UPPER_PLOT_HEIGHT"
          class="risk-window"
        />
        <rect
          v-if="shutdownBand"
          :x="shutdownBand.x"
          :y="PAD_TOP"
          :width="shutdownBand.width"
          :height="UPPER_PLOT_HEIGHT"
          class="shutdown-band"
        />
      </g>

      <g class="axes-layer">
        <line :x1="PAD_LEFT" :x2="PAD_LEFT" :y1="PAD_TOP" :y2="PAD_TOP + UPPER_PLOT_HEIGHT" class="axis-line" />
        <line :x1="PAD_LEFT" :x2="CHART_WIDTH - PAD_RIGHT" :y1="PAD_TOP + UPPER_PLOT_HEIGHT" :y2="PAD_TOP + UPPER_PLOT_HEIGHT" class="axis-line" />

        <g v-for="tick in yTicks" :key="`y-tick-${tick.value}`" class="axis-tick-y">
          <line :x1="PAD_LEFT - 5" :x2="PAD_LEFT" :y1="tick.y" :y2="tick.y" class="axis-line" />
          <text :x="PAD_LEFT - 9" :y="tick.y + 4" text-anchor="end" class="tick-label">{{ tick.label }}</text>
        </g>

        <g v-for="tick in xTicks" :key="`x-tick-${tick.value}`" class="axis-tick-x">
          <line :x1="tick.x" :x2="tick.x" :y1="PAD_TOP + UPPER_PLOT_HEIGHT" :y2="PAD_TOP + UPPER_PLOT_HEIGHT + 5" class="axis-line" />
          <text :x="tick.x" :y="CHART_HEIGHT - 8" text-anchor="middle" class="tick-label">{{ tick.label }}</text>
        </g>

        <text :x="PAD_LEFT" :y="PAD_TOP - 10" class="axis-title">浓度 (ppm)</text>
        <text :x="PAD_LEFT + PLOT_WIDTH / 2" :y="UPPER_HEIGHT - 4" text-anchor="middle" class="axis-title">时间 (s)</text>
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
        <polyline :points="polyline(points, 'cabinetPpm')" class="cabinet" />
        <polyline :points="polyline(points, 'roomPpm')" class="room" />
        <polyline v-if="comparePoints.length" :points="polyline(comparePoints, 'cabinetPpm')" class="cabinet compare" />
        <polyline v-if="comparePoints.length" :points="polyline(comparePoints, 'roomPpm')" class="room compare" />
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

      <g class="interlock-layer">
        <line :x1="PAD_LEFT" :x2="CHART_WIDTH - PAD_RIGHT" :y1="LOWER_TOP + LOWER_PLOT_HEIGHT" :y2="LOWER_TOP + LOWER_PLOT_HEIGHT" class="axis-line" />
        <text :x="PAD_LEFT" :y="LOWER_TOP + 12" class="axis-title">联锁事件</text>
        <g v-for="event in eventMarks" :key="event.key">
          <line :x1="event.x" :x2="event.x" :y1="PAD_TOP" :y2="LOWER_TOP + LOWER_PLOT_HEIGHT" class="event-line" />
          <text :x="event.x + 4" :y="event.y" class="event-label">{{ event.kind }} · {{ formatTime(event.timeSeconds) }}</text>
        </g>
      </g>

      <g v-if="hover" class="hover-layer">
        <line :x1="hover.x" :x2="hover.x" :y1="PAD_TOP" :y2="LOWER_TOP + LOWER_PLOT_HEIGHT" class="crosshair" />
        <text :x="Math.min(CHART_WIDTH - PAD_RIGHT - 8, hover.x + 8)" :y="PAD_TOP + 14" class="hover-label">
          {{ formatTime(hover.timeSeconds) }} · 气柜 {{ formatPpm(hover.cabinetPpm) }} ppm · 房间 {{ formatPpm(hover.roomPpm) }} ppm
        </text>
      </g>
    </svg>

    <div class="legend">
      <span><i class="swatch cabinet-dot" />气柜浓度 (ppm)</span>
      <span><i class="swatch room-dot" />房间浓度 (ppm)</span>
      <span v-if="compareSeries.length"><i class="swatch compare-dot" />对照工况 B</span>
      <span v-for="threshold in normalizedThresholds" :key="threshold.key">
        <i class="swatch threshold-dot" />
        {{ threshold.label }}: {{ formatPpm(threshold.valuePpm) }} ppm
        <template v-if="threshold.exceededAtSeconds != null">（越阈 {{ formatTime(threshold.exceededAtSeconds) }}）</template>
        <template v-else>（未越阈）</template>
      </span>
    </div>

    <table v-if="deltaRows.length" class="delta-table">
      <caption>工况 A 与对照工况 B 峰值差</caption>
      <thead><tr><th>指标</th><th>工况 A</th><th>工况 B</th><th>Δ</th></tr></thead>
      <tbody>
        <tr v-for="row in deltaRows" :key="row.label">
          <td>{{ row.label }}</td>
          <td>{{ formatPpm(row.a) }} ppm</td>
          <td>{{ formatPpm(row.b) }} ppm</td>
          <td>{{ formatPpm(row.delta) }} ppm</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.concentration-chart { display: grid; gap: 10px; }
.chart-header { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.chart-controls { display: flex; flex-wrap: wrap; gap: 8px 12px; }
.toggle { display: inline-flex; align-items: center; gap: 6px; color: var(--s4j-text-secondary); font-size: 16px; }
.toggle input { width: 16px; height: 16px; }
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
.compare { stroke-dasharray: 6 4; opacity: 0.85; }
.peak-dot--cabinet { fill: var(--s4j-accent); stroke: var(--s4j-surface); stroke-width: 1.5; }
.peak-dot--room { fill: var(--s4j-info); stroke: var(--s4j-surface); stroke-width: 1.5; }
.peak-label { font-family: var(--s4j-font-mono); font-size: 11px; font-weight: 600; }
.peak-label--cabinet { fill: var(--s4j-accent-soft); }
.peak-label--room { fill: var(--s4j-info); }
.risk-window { fill: color-mix(in srgb, var(--risk-high) 12%, transparent); }
.shutdown-band { fill: color-mix(in srgb, var(--s4j-accent) 10%, transparent); }
.event-line { stroke: var(--s4j-accent-soft); stroke-width: 1; stroke-dasharray: 3 3; opacity: 0.7; }
.event-label { fill: var(--s4j-text-secondary); font-size: 10px; }
.crosshair { stroke: var(--s4j-text-primary); stroke-width: 1; opacity: 0.45; }
.hover-label { fill: var(--s4j-text-primary); font-size: 11px; }
.empty { color: var(--s4j-text-secondary); font-size: var(--s4j-text-md); }
.legend { display: flex; flex-wrap: wrap; gap: 10px 16px; color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.swatch { width: 14px; height: 3px; border-radius: 2px; display: inline-block; }
.cabinet-dot { background: var(--s4j-accent); }
.room-dot { background: var(--s4j-info); }
.compare-dot { background: repeating-linear-gradient(90deg, var(--s4j-accent) 0 4px, transparent 4px 7px); }
.threshold-dot { height: 0; border-top: 2px dashed var(--risk-high); }
.delta-table { width: 100%; border-collapse: collapse; font-size: var(--s4j-text-md); }
.delta-table th, .delta-table td { border: 1px solid var(--s4j-border); padding: 8px; text-align: left; }
</style>
