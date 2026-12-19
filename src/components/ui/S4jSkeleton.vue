<script setup>
defineProps({
  /** card（标题 + 指标块）/ table（表格行）/ text（文本行） */
  type: { type: String, default: 'text' },
  rows: { type: Number, default: 3 }
})
</script>

<template>
  <div :class="['s4j-skeleton', `s4j-skeleton--${type}`]" aria-hidden="true">
    <template v-if="type === 'card'">
      <div class="s4j-skeleton__line s4j-skeleton__line--title" />
      <div class="s4j-skeleton__grid">
        <div v-for="i in 3" :key="i" class="s4j-skeleton__block" />
      </div>
      <div v-for="i in Math.max(rows - 1, 1)" :key="`r${i}`" class="s4j-skeleton__line" />
    </template>
    <template v-else-if="type === 'table'">
      <div class="s4j-skeleton__line s4j-skeleton__line--head" />
      <div v-for="i in rows" :key="i" class="s4j-skeleton__line s4j-skeleton__line--row" />
    </template>
    <template v-else>
      <div
        v-for="i in rows"
        :key="i"
        class="s4j-skeleton__line"
        :style="{ width: i === rows ? '62%' : '100%' }"
      />
    </template>
  </div>
</template>

<style scoped>
.s4j-skeleton { display: grid; gap: 10px; }
.s4j-skeleton__line { height: 13px; border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay-strong); animation: s4j-skeleton-pulse 1.6s var(--s4j-ease-expo) infinite; }
.s4j-skeleton__line--title { height: 18px; width: 38%; }
.s4j-skeleton__line--head { height: 16px; width: 100%; }
.s4j-skeleton__line--row { height: 14px; width: 100%; }
.s4j-skeleton__grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.s4j-skeleton__block { height: 56px; border-radius: var(--s4j-radius-sm); background: var(--s4j-surface-overlay-strong); animation: s4j-skeleton-pulse 1.6s var(--s4j-ease-expo) infinite; }
@keyframes s4j-skeleton-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
</style>
