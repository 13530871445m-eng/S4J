<script setup>
import SimulationBadge from './SimulationBadge.vue'
import { TELEMETRY_QUALITY_LABELS, TELEMETRY_SOURCE_LABELS, displayLabel } from '@/config/workbenchDisplayText.js'

defineProps({ snapshot: { type: Object, default: () => ({}) }, loading: { type: Boolean, default: false }, replayStatus: { type: String, default: 'idle' }, replayError: { type: String, default: '' } })
defineEmits(['load-simulation', 'load-file-replay', 'replay'])

function sourceText(value) {
  return displayLabel(TELEMETRY_SOURCE_LABELS, value, '来源待确认')
}

function qualityText(value) {
  return displayLabel(TELEMETRY_QUALITY_LABELS, value)
}
</script>

<template>
  <section class="telemetry-panel" aria-labelledby="telemetry-title">
    <header><h2 id="telemetry-title">遥测输入</h2><SimulationBadge v-if="snapshot.sourceType === 'simulation'" /></header>
    <p v-if="snapshot.sourceType === 'simulation'" class="notice">当前为仿真数据，不代表现场观测。</p>
    <p v-else-if="snapshot.sourceType === 'file-replay'" class="notice">文件回放（未经现场验证）</p>
    <p v-else class="notice">真实遥测适配器未连接</p>
    <dl class="metadata"><div><dt>数据提供方</dt><dd>{{ snapshot.provider || '—' }}</dd></div><div><dt>数据来源</dt><dd>{{ sourceText(snapshot.sourceType) }}</dd></div><div><dt>数据质量</dt><dd>{{ qualityText(snapshot.quality) }}</dd></div><div><dt>场景 ID</dt><dd>{{ snapshot.scenarioId || '—' }}</dd></div><div><dt>种子</dt><dd>{{ snapshot.seed ?? '—' }}</dd></div><div><dt>生成时间</dt><dd>{{ snapshot.generatedAt || '—' }}</dd></div></dl>
    <div class="signals"><strong>信号</strong><span v-if="!snapshot.signals?.length">暂无信号</span><code v-for="(signal, index) in snapshot.signals || []" :key="index">{{ JSON.stringify(signal) }}</code></div>
    <button data-action="validate-replay" type="button" :disabled="loading || replayStatus === 'validating'" @click="$emit('replay')">{{ replayStatus === 'validating' ? '正在校验回放…' : '校验当前回放' }}</button>
    <p v-if="replayStatus === 'valid'" class="replay-status">回放校验完成：未经现场验证。</p>
    <p v-if="replayStatus === 'invalid'" class="replay-error">{{ replayError || '回放校验失败。' }}</p>
  </section>
</template>

<style scoped>
.telemetry-panel { display: grid; gap: 14px; }
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; } h2 { margin: 0; font-size: var(--s4j-text-lg); }
.notice { margin: 0; color: var(--risk-medium); font-size:var(--s4j-text-md); }
.metadata { display: grid; gap: 9px; margin: 0; } .metadata div { display: grid; grid-template-columns: 92px minmax(0,1fr); gap: 8px; } dt { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); } dd { margin: 0; overflow-wrap: anywhere; font-size:var(--s4j-text-md); }
.signals { display: grid; gap: 8px; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); } code { overflow-wrap: anywhere; color: var(--s4j-accent-soft); } button { min-height: 42px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); color: var(--s4j-accent-soft); background: color-mix(in srgb, var(--s4j-accent) 15%, transparent); } button:disabled { opacity: .45; } .replay-status { margin: 0; color: var(--s4j-accent-soft); } .replay-error { margin: 0; color: var(--risk-high); }
</style>
