<script setup>
import { ref, computed } from 'vue'
import { computeScmPosterior } from '@shared/services/accimapInference.js'

const props = defineProps({
  // 事故数据（用于调用 SCM）
  accidents: { type: Array, default: () => [] },
  // 可选：预设的干预变量列表
  variables: { type: Array, default: () => ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'] }
})

const interventionVar = ref('L4')
const interventionValue = ref(0)
const outcomeVar = ref('L1')
const loading = ref(false)
const result = ref(null)
const error = ref(null)

async function runCounterfactual() {
  loading.value = true
  error.value = null
  try {
    result.value = await computeScmPosterior({
      accidents: props.accidents,
      intervention: {
        variable: interventionVar.value,
        observedValue: 1,
        counterfactualValue: Number(interventionValue.value),
        outcome: outcomeVar.value
      }
    })
  } catch (e) {
    error.value = e?.message || '反事实推断失败'
  } finally {
    loading.value = false
  }
}

const counterfactual = computed(() => result.value?.posterior?.counterfactual || null)

const baseline = computed(() => Number(counterfactual.value?.baseline ?? 0))

const intervened = computed(() => Number(counterfactual.value?.intervened ?? 0))

const reduction = computed(() => {
  if (!counterfactual.value) return 0
  const b = baseline.value
  if (b > 0) {
    return Number(((b - intervened.value) / b * 100).toFixed(1))
  }
  return 0
})

const sourceLabel = computed(() => {
  switch (result.value?.source) {
    case 'scm':
      return 'SCM'
    case 'heuristic-fallback':
      return '启发式降级'
    case 'cache':
      return '缓存'
    default:
      return result.value?.source || '未知'
  }
})

const methodLabel = computed(() =>
  counterfactual.value?.method || result.value?.method || 'truncated-factorization'
)

const citationText = computed(() =>
  counterfactual.value?.citation
  || result.value?.citation
  || 'Pearl, J. (2009). Causality, Ch.3. Truncated factorization.'
)

function formatProb(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return '—'
  return `${(num * 100).toFixed(1)}%`
}

function probWidth(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return 0
  return Math.max(0, Math.min(100, num * 100))
}
</script>

<template>
  <section class="counterfactual-panel" aria-label="反事实推理面板">
    <header class="panel-header">
      <div>
        <span class="eyebrow">因果推断 · What-if</span>
        <h3>干预对比（截断因子化）</h3>
      </div>
      <span class="method-tag">Pearl 2009 Ch.3</span>
    </header>

    <div class="controls">
      <label class="control">
        <span class="control-label">干预变量</span>
        <select v-model="interventionVar" :disabled="loading">
          <option v-for="v in variables" :key="v" :value="v">{{ v }}</option>
        </select>
      </label>
      <label class="control">
        <span class="control-label">干预值</span>
        <input
          v-model.number="interventionValue"
          type="number"
          min="0"
          max="1"
          step="1"
          :disabled="loading"
        />
      </label>
      <label class="control">
        <span class="control-label">结果变量</span>
        <select v-model="outcomeVar" :disabled="loading">
          <option v-for="v in variables" :key="v" :value="v">{{ v }}</option>
        </select>
      </label>
      <button
        type="button"
        class="run-button"
        :disabled="loading"
        @click="runCounterfactual"
      >
        {{ loading ? '计算中…' : '运行反事实' }}
      </button>
    </div>

    <div v-if="error" class="error" role="alert">{{ error }}</div>

    <div v-if="result" class="result">
      <div class="result-meta">
        <span class="source-badge" :class="`source-${result.source}`">{{ sourceLabel }}</span>
        <span class="method-line">方法：{{ methodLabel }}</span>
      </div>

      <div v-if="result.source === 'heuristic-fallback'" class="warning">
        Python SCM 不可用，已降级为启发式估计
      </div>

      <div v-if="counterfactual" class="metrics">
        <div class="metric">
          <span class="metric-label">基线概率</span>
          <span class="metric-value">{{ formatProb(baseline) }}</span>
          <div class="metric-bar">
            <i :style="{ width: `${probWidth(baseline)}%` }" />
          </div>
        </div>
        <div class="metric">
          <span class="metric-label">干预后概率</span>
          <span class="metric-value">{{ formatProb(intervened) }}</span>
          <div class="metric-bar">
            <i class="bar-intervened" :style="{ width: `${probWidth(intervened)}%` }" />
          </div>
        </div>
        <div class="metric">
          <span class="metric-label">降低百分比</span>
          <span class="metric-value" :class="{ positive: reduction > 0 }">{{ reduction }}%</span>
        </div>
      </div>

      <p v-else class="empty-note">反事实结果未返回（可能因 Python 端降级或缺数据）。</p>

      <footer class="citation">
        <span>引用：{{ citationText }}</span>
      </footer>
    </div>

    <p v-else-if="!loading && !error" class="empty-note">
      选择干预变量与结果变量，点击「运行反事实」计算截断因子化 do 干预。这不是完整的 Twin Network。
    </p>
  </section>
</template>

<style scoped>
.counterfactual-panel {
  min-width: 0;
  padding: var(--s4j-space-4);
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-md);
  background: color-mix(in srgb, var(--s4j-bg) 28%, transparent);
  color: var(--s4j-text-primary);
}

.panel-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--s4j-space-4);
  margin-bottom: var(--s4j-space-3);
}
.eyebrow {
  color: var(--s4j-accent-soft);
  font-size:var(--s4j-text-xs);
}
.panel-header h3 {
  margin: 3px 0 0;
  font-size:var(--s4j-text-lg);
}
.method-tag {
  flex: 0 0 auto;
  padding: 5px 10px;
  border: 1px solid color-mix(in srgb, var(--s4j-accent) 38%, transparent);
  border-radius: 999px;
  color: var(--s4j-accent-soft);
  background: var(--s4j-accent-bg);
  font-size:var(--s4j-text-sm);
  white-space: nowrap;
}

.controls {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: var(--s4j-space-3);
  align-items: end;
  margin-bottom: var(--s4j-space-3);
}
.control {
  display: grid;
  gap: 5px;
  min-width: 0;
}
.control-label {
  color: var(--s4j-text-secondary);
  font-size:var(--s4j-text-sm);
}
.control select,
.control input {
  min-height: var(--s4j-control-height);
  padding: 0 10px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-sm);
  background: var(--s4j-surface);
  color: var(--s4j-text-primary);
  transition: border-color var(--s4j-duration-fast) ease;
}
.control select:focus-visible,
.control input:focus-visible {
  border-color: var(--s4j-accent);
  outline: none;
  box-shadow: var(--s4j-focus-ring);
}
.control select:disabled,
.control input:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.run-button {
  min-height: var(--s4j-control-height);
  padding: 0 16px;
  border: 1px solid color-mix(in srgb, var(--s4j-accent) 45%, transparent);
  border-radius: var(--s4j-radius-sm);
  color: var(--s4j-accent-soft);
  background: color-mix(in srgb, var(--s4j-accent) 18%, transparent);
  cursor: pointer;
  transition: background-color var(--s4j-duration-fast) ease, border-color var(--s4j-duration-fast) ease;
}
.run-button:hover:not(:disabled) {
  background: color-mix(in srgb, var(--s4j-accent) 32%, transparent);
  border-color: var(--s4j-accent-hover);
}
.run-button:focus-visible {
  outline: none;
  box-shadow: var(--s4j-focus-ring);
}
.run-button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.error {
  margin-bottom: var(--s4j-space-3);
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--risk-extreme) 45%, transparent);
  border-radius: var(--s4j-radius-sm);
  background: color-mix(in srgb, var(--risk-extreme) 12%, transparent);
  color: var(--risk-high);
  font-size:var(--s4j-text-base);
}

.result {
  display: grid;
  gap: var(--s4j-space-3);
}
.result-meta {
  display: flex;
  align-items: center;
  gap: var(--s4j-space-3);
  flex-wrap: wrap;
}
.source-badge {
  padding: 4px 10px;
  border-radius: 999px;
  font-size:var(--s4j-text-sm);
  font-weight: 600;
  border: 1px solid transparent;
  white-space: nowrap;
}
.source-scm {
  color: var(--risk-low);
  background: color-mix(in srgb, var(--risk-low) 16%, transparent);
  border-color: color-mix(in srgb, var(--risk-low) 45%, transparent);
}
.source-heuristic-fallback {
  color: var(--risk-medium);
  background: color-mix(in srgb, var(--risk-high) 16%, transparent);
  border-color: color-mix(in srgb, var(--risk-high) 45%, transparent);
}
.source-cache {
  color: var(--s4j-text-secondary);
  background: var(--s4j-surface-overlay-strong);
  border-color: var(--s4j-border-hover);
}
.method-line {
  color: var(--s4j-text-secondary);
  font-size:var(--s4j-text-sm);
}

.warning {
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--risk-high) 45%, transparent);
  border-radius: var(--s4j-radius-sm);
  background: color-mix(in srgb, var(--risk-high) 12%, transparent);
  color: var(--risk-medium);
  font-size:var(--s4j-text-base);
}

.metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: var(--s4j-space-3);
}
.metric {
  display: grid;
  gap: 6px;
  padding: 12px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-sm);
  background: var(--s4j-surface-overlay);
}
.metric-label {
  color: var(--s4j-text-secondary);
  font-size:var(--s4j-text-sm);
}
.metric-value {
  color: var(--s4j-text-primary);
  font-size:var(--s4j-text-2xl);
  font-variant-numeric: tabular-nums;
}
.metric-value.positive {
  color: var(--s4j-accent-soft);
}
.metric-bar {
  height: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--s4j-surface-overlay-strong);
}
.metric-bar i {
  display: block;
  height: 100%;
  min-width: 2px;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--s4j-accent-soft), var(--s4j-accent));
  transition: width var(--s4j-duration-normal) ease;
}
.metric-bar i.bar-intervened {
  background: linear-gradient(90deg, var(--risk-high), var(--risk-extreme));
}

.citation {
  margin: 0;
  padding-top: var(--s4j-space-2);
  border-top: 1px dashed var(--s4j-border);
  color: var(--s4j-text-muted);
  font-size:var(--s4j-text-xs);
  line-height: 1.6;
}

.empty-note {
  margin: 0;
  padding: var(--s4j-space-3) 0;
  color: var(--s4j-text-secondary);
  font-size:var(--s4j-text-base);
  line-height: 1.6;
}

@media (max-width: 720px) {
  .panel-header {
    flex-direction: column;
    align-items: flex-start;
  }
  .controls {
    grid-template-columns: 1fr;
  }
}
</style>
