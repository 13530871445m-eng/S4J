<script setup>
defineProps({ step: { type: String, default: 'scenario' } })
const emit = defineEmits(['change'])
const steps = [
  ['scenario', '场景配置'],
  ['telemetry', '遥测输入'],
  ['consequence', '后果分析'],
  ['barriers', '屏障评估'],
  ['report', '报告与证据']
]
</script>

<template>
  <nav class="special-gas-step-bar" aria-label="特气分析步骤">
    <button v-for="item in steps" :key="item[0]" type="button" :class="{ active: step === item[0] }" @click="emit('change', item[0])">{{ item[1] }}</button>
  </nav>
</template>

<style scoped>
.special-gas-step-bar { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0; }
button { min-height: 44px; padding: 0 14px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); color: var(--s4j-text-secondary); background: var(--s4j-surface); font-size:var(--s4j-text-md); cursor: pointer; }
button.active { color: var(--s4j-accent-soft); border-color: var(--s4j-accent); background: color-mix(in srgb, var(--s4j-accent) 16%, transparent); }
</style>

