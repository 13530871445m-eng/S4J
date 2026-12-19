<template>
  <section class="warning-scenario-runner" aria-live="polite">
    <header>
      <div><span>仿真数据</span><strong>{{ running ? '演练进行中' : elapsedMs >= durationMs && durationMs > 0 ? '演练已完成' : '等待启动' }}</strong></div>
      <span>{{ formatDuration(elapsedMs) }} / {{ formatDuration(durationMs) }}</span>
    </header>
    <div
      class="warning-progress"
      role="progressbar"
      aria-label="预警演练进度"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="progressPercent"
    ><span :style="{ width: `${progressPercent}%` }" /></div>
    <div class="warning-sensor-grid">
      <article v-for="sensor in currentSensors" :key="sensor.sensorId || sensor.id" :data-status="sensor.status || 'unknown'">
        <div><span>{{ sensorName(sensor) }}</span><strong>{{ formatSensorValue(sensor) }}</strong></div>
        <p>{{ statusText(sensor.status) }} · 阈值由仿真场景配置</p>
      </article>
      <p v-if="currentSensors.length === 0" class="warning-sensor-grid__empty">当前关键帧没有传感器数据。</p>
    </div>
    <button type="button" @click="reset">重置演练</button>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps({
  scenario: { type: Object, default: () => ({ durationMs: 0, sensorKeyframes: [] }) },
  running: Boolean
})
const emit = defineEmits(['snapshot', 'finished', 'reset'])

const elapsedMs = ref(0)
let rafId = null
let startedAt = null
let lastSerializedSnapshot = ''

const durationMs = computed(() => Math.max(0, Number(props.scenario?.durationMs) || 0))
const keyframes = computed(() => [...(props.scenario?.sensorKeyframes || [])]
  .filter((frame) => Number.isFinite(frame?.atMs))
  .sort((left, right) => left.atMs - right.atMs))
const currentSensors = computed(() => snapshotAt(elapsedMs.value).sensors)
const progressPercent = computed(() => durationMs.value > 0 ? Math.min(100, Math.round((elapsedMs.value / durationMs.value) * 100)) : 0)

const SENSOR_NAMES = Object.freeze({
  pressure: '压力',
  temperature: '温度',
  level: '液位',
  gas: '气体浓度',
  oxygen: '氧气浓度',
  'reactor-pressure': '反应器压力',
  'reactor-temperature': '反应器温度',
  'tank-level': '储罐液位',
  'voc-detector': 'VOC 浓度',
  'oxygen-detector': '氧气浓度',
  'h2s-detector': '硫化氢浓度'
})

function sensorName(sensor) {
  const id = sensor?.sensorId || sensor?.id || ''
  return sensor?.name || SENSOR_NAMES[id] || SENSOR_NAMES[sensor?.type] || id || '未命名传感器'
}

function formatSensorValue(sensor) {
  const value = Number.isFinite(Number(sensor?.value)) ? Number(sensor.value) : '—'
  return `${value}${sensor?.unit ? ` ${sensor.unit}` : ''}`
}

function statusText(status) {
  return ({ normal: '正常', warning: '警告', critical: '危险', unknown: '未知' })[status] || '未知'
}

function formatDuration(value) {
  return `${(Math.max(0, Number(value) || 0) / 1000).toFixed(1)} 秒`
}

function snapshotAt(elapsed) {
  const frame = keyframes.value.reduce((latest, item) => item.atMs <= elapsed ? item : latest, null)
  return {
    elapsedMs: elapsed,
    sensors: JSON.parse(JSON.stringify(frame?.sensors || []))
  }
}

function emitSnapshot({ force = false } = {}) {
  const snapshot = snapshotAt(elapsedMs.value)
  const serialized = JSON.stringify(snapshot)
  if (force || serialized !== lastSerializedSnapshot) {
    lastSerializedSnapshot = serialized
    emit('snapshot', snapshot)
  }
}

function cancelFrame() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
}

function tick(timestamp) {
  if (!props.running) return
  if (startedAt === null) startedAt = timestamp
  elapsedMs.value = Math.min(durationMs.value, Math.max(0, Math.round(timestamp - startedAt)))
  emitSnapshot()

  if (elapsedMs.value >= durationMs.value) {
    rafId = null
    emit('finished', { elapsedMs: elapsedMs.value })
    return
  }
  rafId = requestAnimationFrame(tick)
}

function start() {
  cancelFrame()
  startedAt = null
  rafId = requestAnimationFrame(tick)
}

function initializeScenario() {
  cancelFrame()
  startedAt = null
  elapsedMs.value = 0
  emitSnapshot({ force: true })
  if (props.running) rafId = requestAnimationFrame(tick)
}

function reset() {
  emit('reset')
  initializeScenario()
}

watch(() => props.running, (running) => {
  if (running) start()
  else cancelFrame()
}, { immediate: true })

watch(() => props.scenario, initializeScenario, { deep: true })
onMounted(() => emitSnapshot({ force: true }))
onBeforeUnmount(cancelFrame)
</script>

<style scoped>
.warning-scenario-runner { margin: 14px; padding: 13px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); background: var(--s4j-surface-overlay); }.warning-scenario-runner > header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }.warning-scenario-runner > header div { display: grid; gap: 3px; }.warning-scenario-runner > header div span { color: var(--s4j-info); font-size:var(--s4j-text-base); }.warning-scenario-runner > header strong { font-size:var(--s4j-text-md); }.warning-scenario-runner > header > span { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); }
.warning-progress { height: 8px; margin: 12px 0; overflow: hidden; border-radius: 999px; background: var(--s4j-surface-overlay-strong); }.warning-progress span { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg,var(--s4j-accent),var(--s4j-info)); transition: width .2s linear; }
.warning-sensor-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 9px; }.warning-sensor-grid article { padding: 11px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: color-mix(in srgb, var(--s4j-surface) 50%, transparent); }.warning-sensor-grid article[data-status="warning"] { border-color: color-mix(in srgb, var(--risk-medium) 45%, transparent); background: color-mix(in srgb, var(--risk-medium) 10%, transparent); }.warning-sensor-grid article[data-status="critical"] { border-color: color-mix(in srgb, var(--risk-extreme) 48%, transparent); background: color-mix(in srgb, var(--s4j-danger) 16%, transparent); }.warning-sensor-grid article > div { display: flex; align-items: baseline; justify-content: space-between; gap: 9px; }.warning-sensor-grid article span { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); }.warning-sensor-grid article strong { font-size:var(--s4j-text-md); }.warning-sensor-grid article p { margin: 7px 0 0; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); line-height: 1.45; }.warning-sensor-grid__empty { grid-column: 1/-1; margin: 0; padding: 18px; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); text-align: center; }
.warning-scenario-runner > button { min-height: 40px; margin-top: 11px; padding: 0 13px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay-strong); color: inherit; font-size:var(--s4j-text-base); cursor: pointer; }.warning-scenario-runner > button:hover,.warning-scenario-runner > button:focus-visible { border-color: color-mix(in srgb, var(--s4j-accent) 50%, transparent); outline: none; }
@media (max-width: 720px) { .warning-sensor-grid { grid-template-columns: 1fr; } }
@media (prefers-reduced-motion: reduce) { .warning-progress span { transition: none; } }
</style>
