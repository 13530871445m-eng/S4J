<template>
  <button type="button" :disabled="disabled" title="使用系统打印功能另存为 PDF" @click="printReport">打印/另存为 PDF</button>
</template>

<script setup>
const props = defineProps({ disabled: Boolean })

function printReport() {
  if (!props.disabled) window.print()
}
</script>

<style scoped>
button { min-height: 40px; padding: 0 13px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); color: var(--s4j-text-primary); font-size:var(--s4j-text-base); cursor: pointer; }button:hover:not(:disabled),button:focus-visible:not(:disabled) { border-color: color-mix(in srgb, var(--s4j-accent) 50%, transparent); outline: none; }button:disabled { color: var(--s4j-text-muted); cursor: not-allowed; opacity: .62; }
</style>
