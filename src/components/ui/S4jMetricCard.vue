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
.s4j-metric-card { padding: 14px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-card); background: var(--s4j-surface-overlay); box-shadow: inset 0 1px 0 var(--s4j-highlight-line); }
.s4j-metric-card strong,
.s4j-metric-card span,
.s4j-metric-card small { display: block; }
/* 数值列：JetBrains Mono + tabular-nums */
.s4j-metric-card strong { font-family: var(--s4j-font-mono); font-size:var(--s4j-text-3xl); font-weight: var(--s4j-font-weight-bold); color: var(--s4j-text-primary); font-variant-numeric: tabular-nums; }
.s4j-metric-card span { margin-top: 4px; color: var(--s4j-text-soft); font-size:var(--s4j-text-base); }
.s4j-metric-card small { margin-top: 5px; color: var(--s4j-text-muted); font-size:var(--s4j-text-xs); }
.s4j-metric-card.accent strong { color: var(--s4j-accent); }
</style>
