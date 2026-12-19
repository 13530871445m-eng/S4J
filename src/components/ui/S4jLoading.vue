<script setup>
defineProps({
  text: { type: String, default: '正在加载…' },
  inline: { type: Boolean, default: false },
  block: { type: Boolean, default: false }
})
</script>

<template>
  <div :class="['s4j-loading', { inline, block }]" role="status" aria-live="polite">
    <span class="s4j-loading__spinner" aria-hidden="true" />
    <span class="s4j-loading__text">{{ text }}</span>
  </div>
</template>

<style scoped>
.s4j-loading { display: inline-flex; align-items: center; gap: 9px; padding: 8px 2px; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); }
.s4j-loading.block { display: flex; justify-content: center; padding: 26px 12px; }
.s4j-loading__spinner { flex: 0 0 auto; width: 15px; height: 15px; border: 2px solid var(--s4j-accent); border-right-color: transparent; border-radius: 50%; animation: s4j-loading-spin 0.8s linear infinite; }
.s4j-loading__text { line-height: 1.4; }
@keyframes s4j-loading-spin { to { transform: rotate(360deg); } }
</style>
