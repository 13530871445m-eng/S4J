<script setup>
defineProps({
  title: { type: String, default: '' },
  compact: { type: Boolean, default: false }
})
</script>

<template>
  <section :class="['s4j-card', { compact }]">
    <header v-if="title || $slots.header" class="card-header">
      <slot name="header"><h3>{{ title }}</h3></slot>
    </header>
    <div class="card-body"><slot /></div>
    <footer v-if="$slots.footer" class="card-footer"><slot name="footer" /></footer>
  </section>
</template>

<style scoped>
/* 边框主导 + 顶部 1px 高光线，去大投影 */
.s4j-card { border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-card); background:var(--s4j-surface); box-shadow:var(--s4j-shadow-card), inset 0 1px 0 var(--s4j-highlight-line); overflow:hidden; }
.card-header,.card-body,.card-footer { padding:var(--s4j-space-4); }.card-header { border-bottom:1px solid var(--s4j-border); }.card-header h3 { margin:0; font-size:var(--s4j-text-md); font-weight:var(--s4j-font-weight-bold); letter-spacing:-0.01em; }.card-footer { border-top:1px solid var(--s4j-border); }.compact .card-header,.compact .card-body,.compact .card-footer { padding:var(--s4j-space-3); }
</style>
