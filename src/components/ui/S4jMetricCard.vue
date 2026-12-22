<script setup>
defineProps({
  /** 大数字/主值 */
  value: { type: [String, Number], default: '' },
  /** 指标名称 */
  label: { type: String, default: '' },
  /** 指标下方的小字说明 */
  hint: { type: String, default: '' },
  /** 强调态（信号橙数字），用于核心指标 */
  accent: { type: Boolean, default: false }
})
</script>

<template>
  <article :class="['s4j-metric-card', { accent }]">
    <strong><slot name="value">{{ value }}</slot></strong>
    <span>{{ label }}</span>
    <small v-if="hint || $slots.hint"><slot name="hint">{{ hint }}</slot></small>
  </article>
</template>

<style scoped>
.s4j-metric-card {
  position: relative;
  overflow: hidden;
  padding: 16px 16px 14px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-card);
  background: var(--s4j-surface-card);
  box-shadow: var(--s4j-shadow-card), inset 0 1px 0 var(--s4j-highlight-line);
  transition: border-color var(--s4j-duration-fast) var(--s4j-ease-expo), transform var(--s4j-duration-fast) var(--s4j-ease-expo), box-shadow var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.s4j-metric-card:hover {
  border-color: var(--s4j-border-hover);
  box-shadow: var(--s4j-shadow-hover), inset 0 1px 0 var(--s4j-highlight-line);
}
.s4j-metric-card.accent {
  border-color: var(--s4j-accent-border);
  background: linear-gradient(180deg, var(--s4j-accent-bg), transparent 56%), var(--s4j-surface-card);
}
.s4j-metric-card.accent::before {
  content: '';
  position: absolute;
  inset: 0 0 auto 0;
  height: 2px;
  background: var(--s4j-accent);
}
.s4j-metric-card strong,
.s4j-metric-card span,
.s4j-metric-card small { display: block; }
/* 数值列：JetBrains Mono + tabular-nums */
.s4j-metric-card strong {
  font-family: var(--s4j-font-mono);
  font-size: var(--s4j-text-3xl);
  font-weight: var(--s4j-font-weight-bold);
  letter-spacing: -0.02em;
  line-height: 1.15;
  color: var(--s4j-text-primary);
  font-variant-numeric: tabular-nums;
}
.s4j-metric-card span {
  margin-top: 6px;
  color: var(--s4j-text-soft);
  font-size: var(--s4j-text-base);
  font-weight: var(--s4j-font-weight-medium);
}
.s4j-metric-card small {
  margin-top: 4px;
  color: var(--s4j-text-muted);
  font-size: var(--s4j-text-xs);
  line-height: 1.45;
}
.s4j-metric-card.accent strong { color: var(--s4j-accent); }
</style>
