<template>
  <section class="trace-evidence-form">
    <p>{{ selectedTypes.length ? `已选择 ${selectedTypes.length} 种事故类型，可开始构建证据链。` : '请至少选择一种事故类型后再开始溯源。' }}</p>
    <button type="button" :disabled="loading || !selectedTypes.length" @click="requestEvaluation">
      {{ loading ? '正在构建证据链…' : '开始事故溯源' }}
    </button>
  </section>
</template>

<script setup>
const props = defineProps({ selectedTypes: { type: Array, default: () => [] }, loading: Boolean })
const emit = defineEmits(['evaluate'])

function requestEvaluation() {
  if (props.selectedTypes.length > 0) emit('evaluate')
}
</script>

<style scoped>
.trace-evidence-form { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--s4j-border); }.trace-evidence-form p { margin: 0 0 7px; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); line-height: 1.45; }.trace-evidence-form button { width: 100%; min-height: 44px; border: 1px solid color-mix(in srgb, var(--s4j-accent) 58%, transparent); border-radius: var(--s4j-radius-control); background: var(--s4j-accent); color: var(--s4j-white); font-size:var(--s4j-text-md); font-weight: 700; cursor: pointer; }.trace-evidence-form button:hover:not(:disabled),.trace-evidence-form button:focus-visible:not(:disabled) { background: var(--s4j-accent); outline: 2px solid color-mix(in srgb, var(--s4j-accent) 20%, transparent); }.trace-evidence-form button:disabled { border-color: var(--s4j-border); background: color-mix(in srgb, var(--s4j-text-muted) 34%, transparent); color: var(--s4j-text-secondary); cursor: not-allowed; }
</style>
