<template>
  <article class="trace-question-card">
    <span>补充证据问题</span>
    <p>{{ question?.text || question?.prompt || question?.label }}</p>
    <div class="trace-question-card__choices">
      <button type="button" title="原始证据明确支持" @click="emit('answer', 'yes')">是</button>
      <button type="button" title="原始证据明确否定" @click="emit('answer', 'no')">否</button>
      <button type="button" title="现有证据不足以判断" @click="emit('answer', 'unknown')">不确定</button>
    </div>
  </article>
</template>

<script setup>
defineProps({ question: { type: Object, default: () => ({}) } })
const emit = defineEmits(['answer'])
</script>

<style scoped>
.trace-question-card { margin-top: 12px; padding: 12px; border: 1px solid color-mix(in srgb, var(--s4j-info) 30%, transparent); border-radius: var(--s4j-radius-control); background: color-mix(in srgb, var(--s4j-info) 10%, transparent); }.trace-question-card > span { color: var(--s4j-info); font-size:var(--s4j-text-base); }.trace-question-card p { margin: 6px 0 10px; color: var(--s4j-text-soft); font-size:var(--s4j-text-md); line-height: 1.55; }.trace-question-card__choices { display: grid; grid-template-columns: repeat(3,1fr); gap: 7px; }.trace-question-card__choices button { min-height: 40px; border: 1px solid color-mix(in srgb, var(--s4j-info) 28%, transparent); border-radius: var(--s4j-radius-control); background: color-mix(in srgb, var(--s4j-surface) 46%, transparent); color: var(--s4j-text-soft); font-size:var(--s4j-text-base); cursor: pointer; }.trace-question-card__choices button:hover,.trace-question-card__choices button:focus-visible { border-color: var(--s4j-info); outline: none; background: color-mix(in srgb, var(--s4j-info) 30%, transparent); }
</style>
