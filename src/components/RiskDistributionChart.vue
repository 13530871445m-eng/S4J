<script setup>
import { computed } from 'vue'
import { usevisData } from '@/stores/visData'

const visData = usevisData()

const distribution = computed(() => visData.getIndexedRiskDistribution())

const total = computed(() => {
  const d = distribution.value
  return d.red + d.orange + d.yellow + d.blue
})

const chartData = computed(() => [
  { label: '重大风险', value: distribution.value.red, color: '#d32f2f', level: '红' },
  { label: '较大风险', value: distribution.value.orange, color: '#f57c00', level: '橙' },
  { label: '一般风险', value: distribution.value.yellow, color: '#fbc02d', level: '黄' },
  { label: '低风险', value: distribution.value.blue, color: '#1976d2', level: '蓝' },
])

const maxValue = computed(() => Math.max(...chartData.value.map(d => d.value), 1))

function getPercentage(value) {
  if (total.value === 0) return 0
  return ((value / total.value) * 100).toFixed(1)
}
</script>

<template>
  <div class="risk-distribution-chart">
    <div class="chart-title">风险分级分布</div>

    <div v-if="total === 0" class="no-data">
      暂无数据
    </div>

    <template v-else>
      <div class="pie-chart">
        <svg viewBox="0 0 200 200" class="pie-svg">
          <g transform="translate(100, 100)">
            <circle
              v-for="(item, idx) in chartData"
              :key="item.level"
              :r="60"
              :stroke="item.color"
              :stroke-width="30"
              fill="none"
              :stroke-dasharray="`${(item.value / total) * 377} ${377 - (item.value / total) * 377}`"
              :stroke-dashoffset="-chartData.slice(0, idx).reduce((sum, d) => sum + (d.value / total) * 377, 0)"
              transform="rotate(-90)"
            />
            <text text-anchor="middle" dy="5" class="pie-total">{{ total }}</text>
            <text text-anchor="middle" dy="20" class="pie-label">总计</text>
          </g>
        </svg>
      </div>

      <div class="bar-chart">
        <div
          v-for="item in chartData"
          :key="item.level"
          class="bar-item"
        >
          <div class="bar-label">
            <span class="risk-dot" :style="{ background: item.color }"></span>
            <span>{{ item.label }}（{{ item.level }}）</span>
          </div>
          <div class="bar-track">
            <div
              class="bar-fill"
              :style="{
                width: `${(item.value / maxValue) * 100}%`,
                background: item.color
              }"
            ></div>
          </div>
          <div class="bar-value">
            {{ item.value }} 起（{{ getPercentage(item.value) }}%）
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.risk-distribution-chart {
  padding: 16px;
}

.chart-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--s4j-text-primary);
  margin-bottom: 12px;
  text-align: center;
}

.no-data {
  text-align: center;
  color: var(--s4j-text-muted);
  font-size: 13px;
  padding: 20px;
}

.pie-chart {
  display: flex;
  justify-content: center;
  margin-bottom: 16px;
}

.pie-svg {
  width: 140px;
  height: 140px;
}

.pie-total {
  font-size: 24px;
  font-weight: bold;
  fill: var(--s4j-text-primary);
}

.pie-label {
  font-size: 12px;
  fill: var(--s4j-text-muted);
}

.bar-chart {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.bar-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.bar-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--s4j-text-secondary);
}

.risk-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
}

.bar-track {
  height: 8px;
  background: var(--s4j-surface-elevated);
  border-radius: 4px;
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: 4px;
  transition: width 0.5s ease;
}

.bar-value {
  font-size: 11px;
  color: var(--s4j-text-muted);
  text-align: right;
}
</style>
