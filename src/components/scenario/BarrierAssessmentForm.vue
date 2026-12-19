<template>
  <section class="barrier-assessment-form">
    <header><span>屏障状态</span><strong>{{ barriers.length }} 项</strong></header>
    <div class="barrier-assessment-form__grid">
      <label v-for="barrier in barriers" :key="barrier.id">
        <span>{{ barrier.name }}</span>
      <select :value="states[barrier.id] ?? ''" @change="setState(barrier.id, $event.target.value)">
        <option value="">请选择</option>
        <option value="normal">正常</option>
        <option value="degraded">退化</option>
        <option value="failed">失效</option>
        <option value="unknown">未知</option>
      </select>
      </label>
    </div>
    <p v-if="barriers.length === 0">当前事故类型没有可配置的屏障目录。</p>
    <button type="button" :disabled="disabled || barriers.length === 0" @click="emit('evaluate')">评估屏障状态</button>
  </section>
</template>

<script setup>
import { ref, watch } from 'vue'

const props = defineProps({ barriers: { type: Array, default: () => [] }, modelValue: { type: Object, default: () => ({}) }, disabled: Boolean })
const emit = defineEmits(['update:modelValue', 'evaluate'])
const states = ref({ ...props.modelValue })

watch(() => props.modelValue, (value) => { states.value = { ...(value || {}) } }, { deep: true })

function setState(id, value) {
  states.value = { ...states.value, [id]: value }
  emit('update:modelValue', { ...states.value })
}
</script>

<style scoped>
.barrier-assessment-form { margin-top: 14px; }.barrier-assessment-form > header { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px; }.barrier-assessment-form > header span { font-size:var(--s4j-text-md); font-weight: 700; }.barrier-assessment-form > header strong { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); }.barrier-assessment-form__grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px; }.barrier-assessment-form label { min-width: 0; display: grid; gap: 6px; padding: 9px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); }.barrier-assessment-form label > span { overflow: hidden; color: var(--s4j-text-primary); font-size:var(--s4j-text-base); text-overflow: ellipsis; white-space: nowrap; }.barrier-assessment-form select { min-height: 40px; width: 100%; padding: 0 8px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: color-mix(in srgb, var(--s4j-surface) 76%, transparent); color: inherit; font-size:var(--s4j-text-base); }.barrier-assessment-form > p { margin: 0; padding: 14px; border: 1px dashed var(--s4j-border); border-radius: var(--s4j-radius-control); color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); text-align: center; }.barrier-assessment-form > button { width: 100%; min-height: 44px; margin-top: 12px; border: 1px solid color-mix(in srgb, var(--s4j-accent) 56%, transparent); border-radius: var(--s4j-radius-control); background: var(--s4j-accent); color: white; font-size:var(--s4j-text-md); font-weight: 700; cursor: pointer; }.barrier-assessment-form > button:disabled { border-color: var(--s4j-border); background: color-mix(in srgb, var(--s4j-text-muted) 34%, transparent); color: var(--s4j-text-secondary); cursor: not-allowed; }
@media (max-width: 720px) { .barrier-assessment-form__grid { grid-template-columns: 1fr; } }
</style>
