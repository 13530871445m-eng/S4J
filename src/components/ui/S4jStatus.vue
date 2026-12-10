<script setup>
defineProps({ tone: { type: String, default: 'neutral' }, label: { type: String, default: '' } })
</script>

<template><span :class="['s4j-status', tone]"><i aria-hidden="true" /><slot>{{ label }}</slot></span></template>

<style scoped>
.s4j-status { display:inline-flex; align-items:center; gap:6px; padding:4px 8px; border-radius:999px; background:var(--s4j-surface-overlay-strong); color:var(--s4j-text-secondary); font-size:13px; }
.s4j-status i { width:6px; height:6px; border-radius:50%; background:currentColor; }
/* 四态全部消费语义令牌，软底用 color-mix 随主题自适配 */
.success { background:color-mix(in srgb, var(--s4j-success) 12%, transparent); color:var(--s4j-success); }
.warning { background:color-mix(in srgb, var(--s4j-warning) 12%, transparent); color:var(--s4j-warning); }
.danger { background:color-mix(in srgb, var(--s4j-danger) 12%, transparent); color:var(--risk-high); }
.info { background:var(--s4j-accent-bg); color:var(--s4j-accent-soft); }
</style>
