<script setup>
defineProps({
  /** 占位图示（单字符/emoji/符号均可，装饰性 aria-hidden） */
  icon: { type: String, default: '▦' },
  title: { type: String, default: '暂无数据' },
  description: { type: String, default: '' }
})
defineEmits(['action'])
</script>

<template>
  <div class="s4j-empty-state">
    <span v-if="icon" class="s4j-empty-state__icon" aria-hidden="true"><slot name="icon">{{ icon }}</slot></span>
    <strong>{{ title }}</strong>
    <p v-if="description">{{ description }}</p>
    <div v-if="$slots.action" class="s4j-empty-state__action"><slot name="action" /></div>
  </div>
</template>

<style scoped>
.s4j-empty-state { display: grid; justify-items: center; gap: 7px; padding: 26px 18px; text-align: center; }
.s4j-empty-state__icon { font-size:var(--s4j-text-3xl); line-height: 1; color: var(--s4j-text-muted); opacity: .8; }
.s4j-empty-state strong { color: var(--s4j-text-primary); font-size:var(--s4j-text-md); font-weight: var(--s4j-font-weight-bold); }
.s4j-empty-state p { max-width: 460px; margin: 0; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); line-height: var(--s4j-leading-relaxed); }
.s4j-empty-state__action { margin-top: 6px; }
</style>
