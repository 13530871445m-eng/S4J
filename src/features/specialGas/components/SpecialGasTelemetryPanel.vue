<script setup>
import { computed, ref } from 'vue'
import SimulationBadge from './SimulationBadge.vue'
import {
  STATUS_LABELS,
  TELEMETRY_QUALITY_LABELS,
  TELEMETRY_SOURCE_LABELS,
  displayLabel
} from '@/config/workbenchDisplayText.js'

const MAX_DISPLAY_SIGNALS = 50

const props = defineProps({
  snapshot: { type: Object, default: () => ({}) },
  loading: { type: Boolean, default: false },
  replayStatus: { type: String, default: 'idle' },
  replayError: { type: String, default: '' }
})
const emit = defineEmits(['load-simulation', 'load-file-replay', 'replay'])

const parseError = ref('')
const loadedFilename = ref('')

function sourceText(value) {
  return displayLabel(TELEMETRY_SOURCE_LABELS, value, '来源待确认')
}

function qualityText(value) {
  return displayLabel(TELEMETRY_QUALITY_LABELS, value)
}

function statusText(value) {
  return displayLabel(STATUS_LABELS, value, '已记录')
}

function formatMetricValue(value) {
  if (value == null || value === '') return '—'
  const numeric = Number(value)
  if (Number.isFinite(numeric)) {
    return Number.isInteger(numeric) ? String(numeric) : numeric.toFixed(2).replace(/\.?0+$/, '')
  }
  return String(value)
}

const rawSignals = computed(() => {
  if (Array.isArray(props.snapshot?.samples) && props.snapshot.samples.length) return props.snapshot.samples
  if (Array.isArray(props.snapshot?.signals)) return props.snapshot.signals
  return []
})

const signalCards = computed(() => rawSignals.value.slice(0, MAX_DISPLAY_SIGNALS).map((entry, index) => {
  if (entry && typeof entry === 'object' && entry.signals && typeof entry.signals === 'object' && !Array.isArray(entry.signals)) {
    const metrics = Object.entries(entry.signals).map(([key, value]) => ({
      key,
      value: formatMetricValue(value)
    }))
    return {
      key: `sample-${index}-${entry.recordedAt || ''}`,
      title: entry.label || entry.name || `采样点 #${index + 1}`,
      timestamp: entry.recordedAt || entry.timestamp || '',
      status: entry.status || (props.snapshot?.sourceType === 'file-replay' ? 'complete' : 'normal'),
      metrics
    }
  }

  const label = entry?.name || entry?.id || `信号 #${index + 1}`
  const metrics = []
  if (entry && typeof entry === 'object') {
    if (entry.value != null) {
      metrics.push({ key: '当前值', value: `${formatMetricValue(entry.value)}${entry.unit ? ` ${entry.unit}` : ''}` })
    }
    if (entry.threshold != null) {
      metrics.push({ key: '阈值', value: `${formatMetricValue(entry.threshold)}${entry.unit ? ` ${entry.unit}` : ''}` })
    }
    for (const [key, value] of Object.entries(entry)) {
      if (['id', 'name', 'label', 'value', 'unit', 'threshold', 'status', 'recordedAt', 'timestamp'].includes(key)) continue
      if (value != null && typeof value !== 'object') {
        metrics.push({ key, value: formatMetricValue(value) })
      }
    }
  }

  return {
    key: `signal-${index}-${entry?.id || ''}`,
    title: label,
    timestamp: entry?.recordedAt || entry?.timestamp || '',
    status: entry?.status || 'normal',
    metrics
  }
}))

function parseCsvLine(line) {
  const cells = []
  let current = ''
  let inQuotes = false
  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index]
    if (ch === '"') {
      if (inQuotes && line[index + 1] === '"') {
        current += '"'
        index += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  cells.push(current.trim())
  return cells
}

function parseCsvSamples(text) {
  const cleaned = String(text || '').replace(/^\uFEFF/, '')
  const lines = cleaned.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  if (lines.length < 2) throw new Error('CSV 文件至少需要表头和一条采样记录')
  const headers = parseCsvLine(lines[0])
  const timeIndex = headers.findIndex((header) => /^(recordedat|timestamp|time|datetime|时间)$/i.test(header))
  if (timeIndex < 0) throw new Error('CSV 表头缺少时间戳列（recordedAt / timestamp / time）')
  const valueColumns = headers
    .map((name, index) => ({ name, index }))
    .filter((column) => column.index !== timeIndex && column.name)
  if (!valueColumns.length) throw new Error('CSV 表头至少需要一列数值信号')

  return lines.slice(1).map((line, rowIndex) => {
    const cells = parseCsvLine(line)
    const recordedAt = cells[timeIndex]
    if (!recordedAt) throw new Error(`CSV 第 ${rowIndex + 2} 行缺少时间戳`)
    const signals = {}
    for (const column of valueColumns) {
      const raw = cells[column.index]
      if (raw === undefined || raw === '') continue
      const num = Number(raw)
      if (!Number.isFinite(num)) throw new Error(`CSV 第 ${rowIndex + 2} 行列「${column.name}」不是有效数值`)
      signals[column.name] = num
    }
    return { recordedAt, signals }
  })
}

function parseJsonSamples(text) {
  const parsed = JSON.parse(String(text || '').replace(/^\uFEFF/, ''))
  const list = Array.isArray(parsed)
    ? parsed
    : (Array.isArray(parsed?.samples) ? parsed.samples : (Array.isArray(parsed?.signals) ? parsed.signals : null))
  if (!list || !list.length) throw new Error('JSON 回放文件需包含非空样本数组（或 samples 字段）')
  return list
}

function readFileText(file) {
  if (typeof file?.text === 'function') return file.text()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('文件读取失败'))
    reader.readAsText(file)
  })
}

async function handleFileChange(event) {
  const file = event?.target?.files?.[0]
  if (!file) return
  parseError.value = ''
  try {
    const content = await readFileText(file)
    const isCsv = /\.csv$/i.test(file.name) || file.type === 'text/csv'
    const samples = isCsv ? parseCsvSamples(content) : parseJsonSamples(content)
    loadedFilename.value = file.name
    emit('load-file-replay', { filename: file.name, samples })
  } catch (cause) {
    parseError.value = cause?.message || '回放文件解析失败，请检查 JSON 或 CSV 格式。'
  } finally {
    if (event?.target) event.target.value = ''
  }
}
</script>

<template>
  <section class="telemetry-panel" aria-labelledby="telemetry-title">
    <header>
      <h2 id="telemetry-title">遥测输入</h2>
      <SimulationBadge v-if="snapshot.sourceType === 'simulation'" />
    </header>

    <p v-if="snapshot.sourceType === 'simulation'" class="notice">当前为仿真数据，不代表现场观测。</p>
    <p v-else-if="snapshot.sourceType === 'file-replay'" class="notice">文件回放（未经现场验证）</p>
    <p v-else class="notice">现场工业协议已冻结停用，请使用仿真或本地文件回放</p>

    <div class="telemetry-controls">
      <button
        data-action="load-simulation"
        type="button"
        class="action-btn"
        :disabled="loading"
        @click="emit('load-simulation')"
      >
        载入仿真样本
      </button>
      <div class="file-upload-field">
        <label for="special-gas-replay-file" class="file-upload-label">导入 JSON / CSV 回放文件</label>
        <input
          id="special-gas-replay-file"
          data-action="replay-file-input"
          class="file-upload-input"
          type="file"
          accept=".json,.csv,application/json,text/csv"
          :disabled="loading"
          @change="handleFileChange"
        />
      </div>
    </div>
    <p v-if="loadedFilename" class="file-hint">最近导入：{{ loadedFilename }}</p>
    <p v-if="parseError" class="replay-error" role="alert">{{ parseError }}</p>

    <dl class="metadata">
      <div><dt>数据提供方</dt><dd>{{ snapshot.provider || '—' }}</dd></div>
      <div><dt>数据来源</dt><dd>{{ sourceText(snapshot.sourceType) }}</dd></div>
      <div><dt>数据质量</dt><dd>{{ qualityText(snapshot.quality) }}</dd></div>
      <div><dt>场景 ID</dt><dd>{{ snapshot.scenarioId || '—' }}</dd></div>
      <div><dt>种子</dt><dd>{{ snapshot.seed ?? '—' }}</dd></div>
      <div><dt>生成时间</dt><dd>{{ snapshot.generatedAt || '—' }}</dd></div>
    </dl>

    <div class="signals">
      <div class="signals-heading">
        <strong>信号状态列表</strong>
        <span class="signals-count">共 {{ rawSignals.length }} 条</span>
      </div>
      <p v-if="!signalCards.length" class="empty-signals">暂无信号记录，可载入仿真样本或导入本地 JSON / CSV 回放文件。</p>
      <ul v-else class="signal-card-list">
        <li v-for="card in signalCards" :key="card.key" class="signal-card">
          <div class="signal-card__head">
            <strong>{{ card.title }}</strong>
            <span class="signal-status" :data-status="card.status">{{ statusText(card.status) }}</span>
          </div>
          <small v-if="card.timestamp" class="signal-card__time">{{ card.timestamp }}</small>
          <dl v-if="card.metrics.length" class="signal-metrics">
            <div v-for="metric in card.metrics" :key="`${card.key}-${metric.key}`" class="signal-metric-chip">
              <dt>{{ metric.key }}</dt>
              <dd>{{ metric.value }}</dd>
            </div>
          </dl>
        </li>
      </ul>
      <p v-if="rawSignals.length > MAX_DISPLAY_SIGNALS" class="file-hint">
        仅展示前 {{ MAX_DISPLAY_SIGNALS }} 条记录，全部 {{ rawSignals.length }} 条将参与校验。
      </p>
    </div>

    <button
      data-action="validate-replay"
      type="button"
      class="action-btn action-btn--primary"
      :disabled="loading || replayStatus === 'validating'"
      @click="emit('replay')"
    >
      {{ replayStatus === 'validating' ? '正在校验回放…' : '校验当前回放' }}
    </button>
    <p v-if="replayStatus === 'valid'" class="replay-status">回放校验完成：未经现场验证。</p>
    <p v-if="replayStatus === 'invalid'" class="replay-error" role="alert">{{ replayError || '回放校验失败。' }}</p>
  </section>
</template>

<style scoped>
.telemetry-panel { display: grid; gap: 14px; }
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
h2 { margin: 0; font-size: var(--s4j-text-lg); }
.notice { margin: 0; color: var(--risk-medium); font-size: var(--s4j-text-md); }
.telemetry-controls { display: grid; gap: 10px; }
.file-upload-field { display: grid; gap: 6px; }
.file-upload-label { color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); font-weight: 600; }
.file-upload-input {
  width: 100%;
  min-height: 44px;
  padding: 8px 10px;
  border: 1px dashed var(--s4j-border-strong);
  border-radius: var(--s4j-radius-control);
  background: var(--s4j-surface-overlay);
  color: var(--s4j-text-primary);
  font-size: 16px;
}
.file-hint { margin: 0; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.metadata { display: grid; gap: 9px; margin: 0; }
.metadata div { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 8px; }
dt { color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); }
dd { margin: 0; overflow-wrap: anywhere; font-size: var(--s4j-text-md); }
.signals { display: grid; gap: 8px; color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); }
.signals-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.signals-count { font-family: var(--s4j-font-mono); font-size: var(--s4j-text-xs); color: var(--s4j-text-muted); }
.empty-signals { margin: 0; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.signal-card-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; max-height: 280px; overflow-y: auto; }
.signal-card {
  display: grid;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-control);
  background: var(--s4j-surface-overlay);
}
.signal-card__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.signal-card__head strong { color: var(--s4j-text-primary); font-size: var(--s4j-text-base); }
.signal-card__time { color: var(--s4j-text-muted); font-family: var(--s4j-font-mono); font-size: var(--s4j-text-xs); }
.signal-status {
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--s4j-border-hover);
  color: var(--s4j-accent-soft);
  background: var(--s4j-accent-bg);
  font-size: var(--s4j-text-xs);
  white-space: nowrap;
}
.signal-status[data-status='warning'] { color: var(--risk-medium); border-color: color-mix(in srgb, var(--risk-medium) 45%, transparent); }
.signal-status[data-status='alarm'] { color: var(--risk-high); border-color: color-mix(in srgb, var(--risk-extreme) 50%, transparent); }
.signal-metrics { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; }
.signal-metric-chip {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 3px 8px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-control);
  background: var(--s4j-surface);
}
.signal-metric-chip dt { color: var(--s4j-text-secondary); font-size: var(--s4j-text-xs); }
.signal-metric-chip dd { color: var(--s4j-text-primary); font-family: var(--s4j-font-mono); font-size: var(--s4j-text-sm); font-weight: 600; }
.action-btn {
  min-height: 42px;
  padding: 0 14px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-control);
  color: var(--s4j-text-primary);
  background: var(--s4j-surface-overlay);
  cursor: pointer;
}
.action-btn--primary {
  color: var(--s4j-accent-soft);
  border-color: var(--s4j-accent-border);
  background: color-mix(in srgb, var(--s4j-accent) 15%, transparent);
}
.action-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.replay-status { margin: 0; color: var(--s4j-accent-soft); }
.replay-error { margin: 0; color: var(--risk-high); }
</style>
