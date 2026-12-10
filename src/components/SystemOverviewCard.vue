<script setup>
import { computed } from 'vue'
import { usevisData } from '@/stores/visData'
import AppInlineIcon from './AppInlineIcon.vue'

const visData = usevisData()

const totalAccidents = computed(() => visData.excelData.length)

const avgCompleteness = computed(() => {
  try {
    const metrics = visData.getAccimapExtractionMetrics()
    return metrics?.averageCoverageRate ?? 0
  } catch {
    return 0
  }
})

const hintText = computed(() => {
  if (visData.graphMode === 'aggregate') return '点击气泡下钻'
  if (visData.graphMode === 'drilldown') return '点击节点溯源'
  return '系统分析工作台'
})
</script>

<template>
  <div class="overview-card">
    <div class="metric-row" title="数据集规模">
      <AppInlineIcon name="dataset" class="metric-icon" />
      <span class="metric-value">{{ totalAccidents }}</span>
      <span class="metric-unit">起</span>
    </div>
    <div class="metric-row" title="AcciMap 平均完整度">
      <AppInlineIcon name="analytics" class="metric-icon" />
      <span class="metric-value">{{ avgCompleteness }}</span>
      <span class="metric-unit">%</span>
    </div>
    <div class="hint-text">{{ hintText }}</div>
  </div>
</template>

<style scoped>
.overview-card {
  margin: 10px 4px 0;
  padding: 10px 4px;
  border-radius: 12px;
  background: var(--s4j-surface-overlay);
  border: 1px solid var(--s4j-border);
  color: var(--s4j-text-primary);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.metric-row {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 2px;
  line-height: 1;
}

.metric-icon {
  width: 14px;
  height: 14px;
  color: var(--s4j-text-muted);
  margin-right: 2px;
}

.metric-value {
  font-size: 20px;
  font-weight: 700;
  color: var(--s4j-text-primary);
}

.metric-unit {
  font-size: 11px;
  color: var(--s4j-text-muted);
  font-weight: 500;
}

.hint-text {
  font-size: 10px;
  color: var(--s4j-text-muted);
  text-align: center;
  line-height: 1.3;
  word-break: break-all;
  max-width: 100%;
}
</style>
