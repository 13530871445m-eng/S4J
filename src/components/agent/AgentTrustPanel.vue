<script setup>
import { computed } from 'vue'

const props = defineProps({
  trust: { type: Object, default: null }
})

const RESEARCH_STATUSES = new Set(['research', 'disabled'])

const levelLabel = computed(() => {
  const map = { low: '低', medium: '中', high: '高' }
  return map[props.trust?.level] || '未知'
})

const levelClass = computed(() => {
  const map = { low: 'level-low', medium: 'level-medium', high: 'level-high' }
  return map[props.trust?.level] || 'level-unknown'
})

const releaseLabel = computed(() => {
  const map = { verified: '已验证', research: '研究阶段', disabled: '已禁用' }
  return map[props.trust?.releaseStatus] || '未知'
})

const isResearch = computed(() => RESEARCH_STATUSES.has(props.trust?.releaseStatus))

function pct(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return '—'
  return `${Math.round(num * 100)}%`
}
</script>

<template>
  <section class="agent-trust-panel" role="region" aria-label="信任评估">
    <header class="trust-header">
      <h3>信任评估</h3>
      <span
        class="trust-level"
        :class="levelClass"
        data-testid="trust-level"
      >{{ levelLabel }}</span>
    </header>

    <dl class="trust-components">
      <div class="trust-row">
        <dt>证据覆盖</dt>
        <dd>{{ pct(trust?.evidenceCoverage) }}</dd>
      </div>
      <div class="trust-row">
        <dt>数据覆盖</dt>
        <dd>{{ pct(trust?.dataCoverage) }}</dd>
      </div>
      <div class="trust-row">
        <dt>工具覆盖</dt>
        <dd>{{ pct(trust?.toolCoverage) }}</dd>
      </div>
      <div class="trust-row">
        <dt>发布状态</dt>
        <dd>{{ releaseLabel }}</dd>
      </div>
    </dl>

    <p v-if="isResearch" class="trust-disclaimer" role="note">
      研究能力，不能作为已验证结论
    </p>
  </section>
</template>

<style scoped>
.agent-trust-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.trust-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.trust-header h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: var(--s4j-text-primary);
}
.trust-level {
  padding: 2px 10px;
  border: 1px solid;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
}
.level-low {
  border-color: color-mix(in srgb, var(--risk-extreme) 50%, transparent);
  background: color-mix(in srgb, var(--risk-extreme) 12%, transparent);
  color: var(--risk-high);
}
.level-medium {
  border-color: color-mix(in srgb, var(--risk-medium) 50%, transparent);
  background: color-mix(in srgb, var(--risk-medium) 12%, transparent);
  color: var(--risk-medium);
}
.level-high {
  border-color: color-mix(in srgb, var(--risk-low) 50%, transparent);
  background: color-mix(in srgb, var(--risk-low) 12%, transparent);
  color: var(--risk-low);
}
.level-unknown {
  border-color: var(--s4j-border);
  background: color-mix(in srgb, var(--s4j-surface) 60%, transparent);
  color: var(--s4j-text-secondary);
}
.trust-components {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.trust-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 0;
  border-bottom: 1px solid var(--s4j-border);
  font-size: 13px;
}
.trust-row:last-child {
  border-bottom: none;
}
.trust-row dt {
  color: var(--s4j-text-secondary);
}
.trust-row dd {
  margin: 0;
  color: var(--s4j-text-primary);
  font-weight: 600;
}
.trust-disclaimer {
  margin: 0;
  padding: 6px 10px;
  border: 1px solid color-mix(in srgb, var(--risk-medium) 40%, transparent);
  border-radius: 6px;
  background: color-mix(in srgb, var(--risk-medium) 10%, transparent);
  color: var(--risk-medium);
  font-size: 12px;
}
</style>
