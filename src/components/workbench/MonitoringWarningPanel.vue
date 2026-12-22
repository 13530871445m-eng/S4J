<script setup>
import { computed } from 'vue'
import S4jLoading from '@/components/ui/S4jLoading.vue'
import S4jButton from '@/components/ui/S4jButton.vue'
import {
  CONNECTION_LABELS,
  TELEMETRY_QUALITY_LABELS,
  TELEMETRY_SOURCE_LABELS,
  displayLabel
} from '@/config/workbenchDisplayText.js'

const props = defineProps({
  snapshot: { type: Object, default: null },
  capabilities: { type: Object, default: () => ({ providers: [] }) },
  selectedScenarioId: { type: String, default: '' },
  history: { type: Array, default: () => [] },
  warnings: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  connectionState: { type: String, default: 'offline' },
  simulationTick: { type: Number, default: 0 },
  playbackState: { type: String, default: 'stopped' },
  simulationError: { type: String, default: '' }
})

const emit = defineEmits([
  'acknowledge',
  'open-trace',
  'open-graph',
  'retry',
  'scenario-change',
  'simulation-play',
  'simulation-pause',
  'simulation-advance',
  'simulation-reset'
])

const signals = computed(() => props.snapshot?.signals || [])
const warningEvents = computed(() => props.warnings || [])
const simulationProvider = computed(() => (props.capabilities?.providers || []).find((provider) => (
  provider?.key === 'simulation' || provider?.sourceType === 'simulation'
)) || null)
const realProvider = computed(() => (props.capabilities?.providers || []).find((provider) => (
  provider?.key === 'real' || provider?.sourceType === 'real'
)) || null)
const realAdapterText = computed(() => {
  if (!realProvider.value) return '现场适配器状态未知'
  if (!realProvider.value.configured && realProvider.value.available === false) {
    return '现场 OPC UA / Modbus / MQTT 未配置，保持断开。当前监测使用仿真数据。'
  }
  if (realProvider.value.configured) {
    return `现场适配器已配置（${(realProvider.value.transports || []).join(' / ') || '协议未说明'}），读取快照时才会连接，不会把仿真值写成现场观测。`
  }
  return '现场适配器未连接。'
})
const scenarioOptions = computed(() => {
  const provider = simulationProvider.value
  const catalog = Array.isArray(provider?.scenarioCatalog) ? provider.scenarioCatalog : []
  if (catalog.length) return catalog
  return (Array.isArray(provider?.scenarios) ? provider.scenarios : []).map((id) => ({ id, label: id, description: '' }))
})
const selectedScenario = computed(() => scenarioOptions.value.find((item) => (
  String(item?.id) === String(props.selectedScenarioId || props.snapshot?.scenarioId || 'normal')
)) || null)

const sourceText = computed(() => displayLabel(TELEMETRY_SOURCE_LABELS, props.snapshot?.sourceType, '来源待确认'))

const qualityText = computed(() => displayLabel(TELEMETRY_QUALITY_LABELS, props.snapshot?.quality))

const connectionText = computed(() => displayLabel(CONNECTION_LABELS, props.connectionState, '状态未说明'))

const playbackText = computed(() => ({
  playing: '播放中',
  paused: '已暂停',
  stopped: '已停止'
}[props.playbackState] || '状态未说明'))

function signalStatusText(status) {
  return { normal: '正常', warning: '预警', alarm: '报警', unknown: '未知' }[status] || '未说明'
}

function signalWidth(signal) {
  const value = Number(signal?.value)
  const threshold = Number(signal?.threshold)
  if (!Number.isFinite(value) || !Number.isFinite(threshold) || threshold <= 0) return 0
  return Math.min(100, Math.max(4, value / threshold * 72))
}

function trendPoints(signalId) {
  const values = props.history
    .map((item) => item?.signals?.find((signal) => String(signal.id) === String(signalId))?.value)
    .map(Number)
    .filter(Number.isFinite)
  const current = Number(props.snapshot?.signals?.find((signal) => String(signal.id) === String(signalId))?.value)
  if (Number.isFinite(current) && values.length === 0) values.push(current)
  if (values.length === 0) return '0,28 100,28'
  const min = Math.min(...values)
  const max = Math.max(...values, min + 1)
  return values.map((value, index) => {
    const x = values.length === 1 ? 50 : index / (values.length - 1) * 100
    const y = 28 - ((value - min) / (max - min)) * 22
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
}

function candidateNodes(event) {
  return event?.candidateNodes || event?.candidates || event?.snapshot?.candidateNodes || []
}

function candidateAccidents(node) {
  if (Array.isArray(node?.caseSummaries) && node.caseSummaries.length) return node.caseSummaries
  return (Array.isArray(node?.caseIds) ? node.caseIds : []).map((id) => ({ id: String(id) }))
}

function eventSignalNames(event) {
  const ids = event?.signalIds || []
  return ids.map((id) => signals.value.find((signal) => String(signal.id) === String(id))?.name || id).join('、') || '快照级事件'
}

function acknowledge(event) {
  emit('acknowledge', event.id)
}

function timeText(value) {
  if (!value) return '时间未提供'
  return String(value).replace('T', ' ').replace('Z', '')
}
</script>

<template>
  <section class="monitoring-panel" aria-label="监测预警">
    <header class="monitoring-header">
      <div>
        <span class="eyebrow">日常安全分析 · 遥测闭环</span>
        <h1>监测预警</h1>
        <p>信号 → 预警事件 → AcciMap 候选原因 → 处置审计</p>
      </div>
      <div class="monitoring-header-actions">
        <div v-if="snapshot?.sourceType === 'simulation'" data-simulation-scenario class="simulation-scenario-control">
          <label>
            <span>仿真场景</span>
            <select
              :value="selectedScenarioId || snapshot?.scenarioId || 'normal'"
              :disabled="loading || playbackState === 'playing' || !scenarioOptions.length"
              @change="emit('scenario-change', $event.target.value)"
            >
              <option v-if="!scenarioOptions.length" value="">暂无可用仿真场景</option>
              <option v-for="scenario in scenarioOptions" :key="scenario.id" :value="scenario.id">{{ scenario.label || scenario.id }}</option>
            </select>
          </label>
          <small v-if="selectedScenario">{{ selectedScenario.description || '使用固定种子生成可复现仿真快照。' }}</small>
          <small>场景 ID：{{ snapshot?.scenarioId || selectedScenarioId || '未提供' }}</small>
          <div data-simulation-controls class="simulation-controls" aria-label="仿真播放控制">
            <div class="simulation-status" aria-live="polite">
              <span>当前时间点：tick {{ simulationTick }}</span>
              <span :data-simulation-state="playbackState">仿真状态：{{ playbackText }}</span>
            </div>
            <div class="simulation-actions">
              <button
                v-if="playbackState !== 'playing'"
                data-simulation-action="play"
                type="button"
                aria-label="播放仿真"
                :disabled="loading"
                @click="emit('simulation-play')"
              >播放仿真</button>
              <button
                v-else
                data-simulation-action="pause"
                type="button"
                aria-label="暂停仿真"
                @click="emit('simulation-pause')"
              >暂停仿真</button>
              <button
                data-simulation-action="advance"
                type="button"
                aria-label="下一时刻"
                :disabled="loading || playbackState === 'playing'"
                @click="emit('simulation-advance')"
              >下一时刻</button>
              <button
                data-simulation-action="reset"
                type="button"
                aria-label="重置仿真"
                :disabled="loading"
                @click="emit('simulation-reset')"
              >重置仿真</button>
            </div>
            <small v-if="simulationError" data-simulation-error role="alert">{{ simulationError }}</small>
          </div>
        </div>
        <div class="monitoring-badges">
        <span class="source-badge" data-source>{{ sourceText }}</span>
        <span class="quality-badge" :data-quality="snapshot?.quality">数据质量：{{ qualityText }}</span>
        <span class="connection-badge" :data-connection="connectionState">{{ connectionText }}</span>
        </div>
        <p class="adapter-note" data-real-adapter>{{ realAdapterText }}</p>
      </div>
    </header>

    <div v-if="loading" class="panel-state"><S4jLoading text="正在读取监测快照…" /></div>
    <div v-else-if="error" class="panel-state error" role="alert">
      <strong>监测服务暂不可用</strong><span>{{ error }}</span><S4jButton size="sm" variant="primary" @click="emit('retry')">重新读取</S4jButton>
    </div>

    <template v-else>
      <section class="snapshot-meta" aria-label="快照信息">
        <span>数据提供方：{{ snapshot?.providerId || '未提供' }}</span>
        <span>采集时间：{{ timeText(snapshot?.timestamp) }}</span>
        <span>场景：{{ snapshot?.scenarioId || (snapshot?.sourceType === 'real' ? '现场工况' : '未提供') }}</span>
        <template v-if="snapshot?.sourceType === 'simulation'">
          <span>仿真种子：{{ snapshot?.seed ?? '未提供' }}</span>
          <span>生成时间：{{ timeText(snapshot?.generatedAt) }}</span>
        </template>
      </section>

      <section class="monitor-section" aria-labelledby="signal-trend-title">
        <header class="section-heading"><div><span>当前快照</span><h2 id="signal-trend-title">信号趋势</h2></div><small>{{ signals.length }} 个信号</small></header>
        <div v-if="signals.length" class="signal-grid">
          <article v-for="signal in signals" :key="signal.id" :class="['signal-card', `status-${signal.status}`]" :data-signal-status="signal.status">
            <header><div><strong>{{ signal.name }}</strong><span>{{ signal.id }}</span></div><b>{{ signalStatusText(signal.status) }}</b></header>
            <div class="signal-value"><strong>{{ signal.value }}</strong><span>{{ signal.unit }}</span></div>
            <div class="threshold-line"><i :style="{ width: `${signalWidth(signal)}%` }" /><span v-if="signal.threshold != null">阈值 {{ signal.threshold }} {{ signal.unit }}</span></div>
            <svg class="trend-svg" viewBox="0 0 100 32" role="img" :aria-label="`${signal.name}趋势`"><polyline :points="trendPoints(signal.id)" /></svg>
          </article>
        </div>
        <p v-else class="empty-note">当前快照没有可展示的信号；请优先检查数据质量和连接状态。</p>
      </section>

      <section class="monitor-section" aria-labelledby="warning-events-title">
        <header class="section-heading"><div><span>规则状态与升级</span><h2 id="warning-events-title">预警事件</h2></div><small>{{ warningEvents.length }} 条记录</small></header>
        <div v-if="warningEvents.length" class="event-list">
          <article v-for="event in warningEvents" :key="event.id || event.eventKey" class="warning-event" :data-warning-id="event.id">
            <header><div><span>{{ timeText(event.firstSeenAt) }}</span><strong>{{ event.severity === 'alarm' ? '报警' : event.severity === 'warning' ? '预警' : '数据质量' }}</strong></div><b :data-state="event.state">{{ event.state === 'active' ? '处理中' : '已恢复' }}</b></header>
            <p class="event-signals">参与信号：{{ eventSignalNames(event) }} · 最近更新 {{ timeText(event.lastSeenAt) }}</p>
            <div class="candidate-causes">
              <span>候选原因</span>
              <div v-for="node in candidateNodes(event)" :key="node.id || node.label" class="candidate-cause">
                <strong>{{ node.label || node.name }}</strong>
                <template v-if="candidateAccidents(node).length">
                  <button v-for="summary in candidateAccidents(node)" :key="summary.id" :data-open-accident="summary.id" type="button" @click="emit('open-trace', { accidentId: String(summary.id) })">查看事故 {{ summary.id }}</button>
                </template>
                <small v-else>暂无可回挂事故</small>
              </div>
              <small v-if="!candidateNodes(event).length">暂无已回挂的 AcciMap 节点</small>
            </div>
            <footer>
              <button v-if="event.state === 'active'" :data-ack-warning-id="event.id" type="button" @click="acknowledge(event)">确认预警</button>
              <button type="button" @click="emit('open-graph', event)">查看因果图</button>
              <span v-if="event.acknowledgedBy">已由 {{ event.acknowledgedBy }} 确认</span>
            </footer>
          </article>
        </div>
        <p v-else class="empty-note">当前没有活动预警；系统仍会保留快照和恢复记录用于复盘。</p>
      </section>
    </template>
  </section>
</template>

<style scoped>
.monitoring-panel { min-height:100%; padding:22px; color:var(--s4j-text-primary); background:transparent; }
.monitoring-header { display:flex; align-items:flex-start; justify-content:space-between; gap:18px; margin-bottom:16px; }
.eyebrow { color:var(--s4j-accent); font-family:var(--s4j-font-mono); font-size:var(--s4j-text-xs); letter-spacing:0.06em; }
.monitoring-header h1 { margin:4px 0; font-size:var(--s4j-text-3xl); letter-spacing:-0.015em; }
.monitoring-header p { margin:0; color:var(--s4j-text-secondary); font-size:var(--s4j-text-base); }
.monitoring-header-actions { display:grid; justify-items:end; gap:10px; }
.monitoring-badges { display:flex; flex-wrap:wrap; justify-content:flex-end; gap:7px; }
.monitoring-badges span { padding:6px 11px; border-radius:999px; font-size:var(--s4j-text-xs); font-weight:var(--s4j-font-weight-medium); white-space:nowrap; }
.source-badge { border:1px solid color-mix(in srgb, var(--s4j-info) 40%, transparent); color:var(--s4j-text-soft); background:color-mix(in srgb, var(--s4j-info) 12%, transparent); }
.quality-badge[data-quality='degraded'],.quality-badge[data-quality='stale'],.quality-badge[data-quality='invalid'] { border:1px solid color-mix(in srgb, var(--risk-medium) 45%, transparent); color:var(--risk-medium); background:color-mix(in srgb, var(--risk-medium) 12%, transparent); }
.quality-badge[data-quality='good'] { border:1px solid var(--s4j-accent-border); color:var(--s4j-accent-soft); background:var(--s4j-accent-bg); }
.connection-badge { border:1px solid var(--s4j-border-hover); color:var(--s4j-text-soft); background:var(--s4j-surface-card); }
.connection-badge[data-connection='online'] { color:var(--s4j-accent-soft); border-color:var(--s4j-accent-border); }
.simulation-scenario-control { min-width:260px; display:grid; gap:7px; padding:12px 14px; border:1px solid var(--s4j-accent-border); border-radius:var(--s4j-radius-card); background:var(--s4j-surface-card); box-shadow:var(--s4j-shadow-card); }
.simulation-scenario-control label { display:grid; grid-template-columns:auto minmax(150px,1fr); align-items:center; gap:8px; }
.simulation-scenario-control label > span { color:var(--s4j-accent-soft); font-size:var(--s4j-text-sm); font-weight:var(--s4j-font-weight-medium); }
.simulation-scenario-control select { min-height:38px; min-width:0; padding:0 9px; border:1px solid var(--s4j-border-strong); border-radius:var(--s4j-radius-control); color:var(--s4j-text-primary); background:var(--s4j-surface-muted); font-size:var(--s4j-text-base); }
.simulation-scenario-control select:focus-visible { outline:none; box-shadow:var(--s4j-focus-ring); }
.simulation-scenario-control small { color:var(--s4j-text-secondary); font-size:var(--s4j-text-sm); line-height:1.45; }
.simulation-controls { display:grid; gap:8px; padding-top:4px; }
.simulation-status { display:flex; flex-wrap:wrap; gap:6px 12px; color:var(--s4j-accent-soft); font-family:var(--s4j-font-mono); font-size:var(--s4j-text-xs); }
.simulation-status span:last-child { color:var(--risk-low); }
.simulation-status span:last-child[data-simulation-state='paused'] { color:var(--risk-medium); }
.simulation-status span:last-child[data-simulation-state='stopped'] { color:var(--s4j-text-soft); }
.simulation-actions { display:flex; flex-wrap:wrap; gap:6px; }
.simulation-actions button { min-height:40px; padding:0 12px; border:1px solid var(--s4j-border-strong); border-radius:var(--s4j-radius-control); color:var(--s4j-text-primary); background:var(--s4j-surface-muted); cursor:pointer; font-size:var(--s4j-text-sm); font-weight:var(--s4j-font-weight-medium); transition:border-color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo); }
.simulation-actions button:hover:not(:disabled),.simulation-actions button:focus-visible { border-color:var(--s4j-accent); outline:none; box-shadow:var(--s4j-focus-ring); }
.simulation-actions button:disabled { cursor:not-allowed; opacity:.48; }
.simulation-actions button:first-child { border-color:transparent; color:var(--s4j-accent-contrast); background:var(--s4j-accent); }
.simulation-actions button:first-child:hover:not(:disabled) { background:var(--s4j-accent-hover); }
.simulation-controls > small { color:var(--risk-high); font-size:var(--s4j-text-xs); line-height:1.4; }
.adapter-note { margin:6px 0 0; color:var(--s4j-text-secondary); font-size:var(--s4j-text-sm); line-height:1.45; }
.panel-state { min-height:300px; display:grid; place-content:center; gap:8px; text-align:center; color:var(--s4j-text-secondary); }
.panel-state.error { color:var(--risk-high); }
.panel-state :deep(.s4j-button) { justify-self:center; margin-top:4px; }
.snapshot-meta { display:flex; flex-wrap:wrap; gap:8px 18px; padding:11px 14px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-card); color:var(--s4j-text-secondary); background:var(--s4j-surface-card); box-shadow:var(--s4j-shadow-card); font-family:var(--s4j-font-mono); font-size:var(--s4j-text-xs); }
.monitor-section { margin-top:14px; padding:16px 18px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-panel); background:var(--s4j-surface-card); box-shadow:var(--s4j-shadow-card), inset 0 1px 0 var(--s4j-highlight-line); }
.section-heading { display:flex; align-items:flex-end; justify-content:space-between; gap:12px; margin-bottom:14px; padding-bottom:10px; border-bottom:1px solid var(--s4j-border); }
.section-heading span { color:var(--s4j-accent); font-family:var(--s4j-font-mono); font-size:var(--s4j-text-xs); }
.section-heading h2 { margin:3px 0 0; font-size:var(--s4j-text-lg); }
.section-heading small { color:var(--s4j-text-secondary); font-family:var(--s4j-font-mono); font-size:var(--s4j-text-xs); }
.signal-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:12px; }
.signal-card { min-width:0; padding:14px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-card); background:var(--s4j-surface-muted); transition:border-color var(--s4j-duration-fast) var(--s4j-ease-expo), transform var(--s4j-duration-fast) var(--s4j-ease-expo); }
.signal-card:hover { border-color:var(--s4j-border-hover); transform:translateY(-1px); }
.signal-card.status-warning { border-color:color-mix(in srgb, var(--risk-medium) 48%, transparent); }
.signal-card.status-alarm { border-color:color-mix(in srgb, var(--risk-extreme) 58%, transparent); background:color-mix(in srgb, var(--risk-extreme) 8%, var(--s4j-surface-muted)); }
.signal-card.status-unknown { border-color:var(--s4j-border-hover); }
.signal-card header { display:flex; justify-content:space-between; gap:8px; }
.signal-card header strong,.signal-card header span { display:block; }
.signal-card header strong { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:var(--s4j-text-base); }
.signal-card header span { margin-top:3px; color:var(--s4j-text-secondary); font-family:var(--s4j-font-mono); font-size:var(--s4j-text-xs); }
.signal-card header b { color:var(--s4j-accent-soft); font-size:var(--s4j-text-xs); }
.status-warning header b { color:var(--risk-medium); }
.status-alarm header b { color:var(--risk-high); }
.signal-value { display:flex; align-items:baseline; gap:6px; margin-top:12px; }
.signal-value strong { font-family:var(--s4j-font-mono); font-variant-numeric:tabular-nums; font-size:var(--s4j-text-3xl); }
.signal-value span { color:var(--s4j-text-secondary); font-size:var(--s4j-text-sm); }
.threshold-line { position:relative; height:7px; margin-top:10px; overflow:visible; border-radius:999px; background:var(--s4j-surface-overlay-strong); }
.threshold-line i { display:block; height:100%; min-width:3px; border-radius:inherit; background:var(--s4j-accent); }
.status-warning .threshold-line i { background:var(--risk-medium); }
.status-alarm .threshold-line i { background:var(--risk-extreme); }
.threshold-line span { display:block; margin-top:6px; color:var(--s4j-text-secondary); font-family:var(--s4j-font-mono); font-size:var(--s4j-text-xs); }
.trend-svg { width:100%; height:35px; margin-top:16px; overflow:visible; }
.trend-svg polyline { fill:none; stroke:var(--s4j-accent-soft); stroke-width:2.4; stroke-linecap:round; stroke-linejoin:round; }
.status-warning .trend-svg polyline { stroke:var(--risk-medium); }
.status-alarm .trend-svg polyline { stroke:var(--risk-high); }
.empty-note { margin:0; padding:22px 0; color:var(--s4j-text-secondary); font-size:var(--s4j-text-base); text-align:center; }
.event-list { display:grid; gap:10px; }
.warning-event { padding:14px; border:1px solid color-mix(in srgb, var(--risk-extreme) 36%, transparent); border-radius:var(--s4j-radius-card); background:color-mix(in srgb, var(--s4j-danger) 10%, var(--s4j-surface-muted)); }
.warning-event header { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; }
.warning-event header span,.warning-event header strong { display:block; }
.warning-event header span { color:var(--s4j-text-secondary); font-family:var(--s4j-font-mono); font-size:var(--s4j-text-xs); }
.warning-event header strong { margin-top:3px; color:var(--risk-high); font-size:var(--s4j-text-md); }
.warning-event header>b { padding:4px 9px; border-radius:999px; color:var(--risk-high); background:color-mix(in srgb, var(--risk-extreme) 17%, transparent); font-size:var(--s4j-text-xs); }
.warning-event header>b[data-state='recovered'] { color:var(--s4j-accent-soft); background:var(--s4j-accent-bg); }
.event-signals { margin:9px 0; color:var(--s4j-text-soft); font-size:var(--s4j-text-sm); }
.candidate-causes { display:flex; align-items:flex-start; flex-wrap:wrap; gap:7px; }
.candidate-causes>span { color:var(--s4j-accent-soft); font-size:var(--s4j-text-xs); }
.candidate-cause { display:flex; align-items:center; flex-wrap:wrap; gap:6px; }
.candidate-cause strong { color:var(--s4j-text-soft); font-size:var(--s4j-text-sm); }
.candidate-causes button { min-height:38px; border:1px solid var(--s4j-accent-border); border-radius:var(--s4j-radius-control); padding:4px 10px; color:var(--s4j-accent-soft); background:var(--s4j-accent-bg); cursor:pointer; font-size:var(--s4j-text-xs); }
.candidate-causes button:hover,.candidate-causes button:focus-visible { border-color:var(--s4j-accent); outline:none; box-shadow:var(--s4j-focus-ring); }
.candidate-causes small { color:var(--s4j-text-secondary); font-size:var(--s4j-text-xs); }
.warning-event footer { display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin-top:12px; }
.warning-event footer button { min-height:38px; border:1px solid var(--s4j-border-hover); border-radius:var(--s4j-radius-control); padding:0 11px; color:var(--s4j-text-primary); background:var(--s4j-surface-card); cursor:pointer; font-size:var(--s4j-text-xs); font-weight:var(--s4j-font-weight-medium); }
.warning-event footer button:first-child { border-color:color-mix(in srgb, var(--risk-extreme) 50%, transparent); color:var(--risk-high); background:color-mix(in srgb, var(--risk-extreme) 12%, transparent); }
.warning-event footer span { color:var(--s4j-text-secondary); font-size:var(--s4j-text-xs); }
@media (max-width:720px) { .monitoring-panel { padding:14px; }.monitoring-header { display:block; }.monitoring-header-actions { justify-items:stretch; margin-top:10px; }.monitoring-badges { justify-content:flex-start; }.simulation-scenario-control { min-width:0; }.snapshot-meta { display:grid; gap:6px; } }
</style>
