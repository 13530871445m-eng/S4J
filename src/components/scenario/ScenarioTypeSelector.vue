<template>
  <fieldset data-testid="scenario-type-selector" class="scenario-type-selector">
    <legend>观察到的事故类型</legend>
    <p>可多选。选择应来自当前现场观察或明确的事故描述。</p>
    <div class="scenario-type-selector__options">
      <label v-for="type in types" :key="type.id" :class="['scenario-type-option', { selected: selectedIds.includes(type.id) }]">
        <input type="checkbox" :value="type.id" :checked="selectedIds.includes(type.id)" @change="toggle(type.id, $event.target.checked)">
        <span>{{ type.label || type.name || type.id }}</span>
      </label>
    </div>
    <p v-if="types.length === 0" class="scenario-type-selector__empty">正在读取案例库支持的事故类型…</p>
  </fieldset>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  types: { type: Array, default: () => [] }
})
const emit = defineEmits(['update:modelValue'])
const selectedIds = computed(() => props.modelValue || [])

function toggle(id, checked) {
  const selected = new Set(selectedIds.value)
  checked ? selected.add(id) : selected.delete(id)
  emit('update:modelValue', [...selected])
}
</script>

<style scoped>
.scenario-type-selector { min-width: 0; margin: 10px 0 0; padding: 0; border: 0; }.scenario-type-selector legend { padding: 0; color: var(--s4j-text-primary); font-size:var(--s4j-text-md); font-weight: 700; }.scenario-type-selector > p { margin: 3px 0 6px; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); line-height: 1.45; }
.scenario-type-selector__options { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 6px; }.scenario-type-option { min-height: 40px; display: flex; align-items: center; gap: 8px; box-sizing: border-box; padding: 7px 9px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); color: var(--s4j-text-primary); font-size:var(--s4j-text-base); line-height: 1.35; cursor: pointer; }.scenario-type-option:hover,.scenario-type-option:focus-within { border-color: color-mix(in srgb, var(--s4j-accent) 50%, transparent); background: var(--s4j-accent-bg); }.scenario-type-option.selected { border-color: color-mix(in srgb, var(--s4j-accent) 62%, transparent); background: var(--s4j-accent-bg); color: var(--s4j-accent-soft); }.scenario-type-option input { width: 16px; height: 16px; flex: 0 0 auto; accent-color: var(--s4j-accent); }.scenario-type-option span { overflow-wrap: anywhere; }.scenario-type-selector__empty { padding: 10px; border: 1px dashed var(--s4j-border); border-radius: var(--s4j-radius-control); text-align: center; }
@media (max-width: 720px) { .scenario-type-selector__options { grid-template-columns: 1fr; } }
</style>
