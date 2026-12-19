<template>
  <button type="button" :disabled="disabled" title="导出当前分析快照为 DOCX" @click="download">导出 DOCX 报告</button>
</template>

<script setup>
import { useScenarioAnalysisStore } from '@/stores/scenarioAnalysis.js'

const store = useScenarioAnalysisStore()
const props = defineProps({ disabled: Boolean })

function download() {
  if (!props.disabled) store.downloadReport()
}
</script>

<style scoped>
button { min-height: 40px; padding: 0 13px; border: 1px solid color-mix(in srgb, var(--s4j-accent) 48%, transparent); border-radius: var(--s4j-radius-control); background: var(--s4j-accent-bg); color: var(--s4j-accent-soft); font-size:var(--s4j-text-base); cursor: pointer; }button:hover:not(:disabled),button:focus-visible:not(:disabled) { border-color: var(--s4j-accent-hover); outline: none; background: color-mix(in srgb, var(--s4j-accent) 18%, transparent); }button:disabled { border-color: var(--s4j-border); background: color-mix(in srgb, var(--s4j-text-muted) 20%, transparent); color: var(--s4j-text-muted); cursor: not-allowed; }
</style>
