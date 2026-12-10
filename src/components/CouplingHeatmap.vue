<template>
  <div class="coupling-heatmap">
    <div class="controls">
      <div class="field-group">
        <label>行因子</label>
        <select v-model="rowField" @change="compute">
          <option v-for="f in AVAILABLE_FIELDS" :key="f" :value="f">{{ f }}</option>
        </select>
      </div>
      <div class="field-group">
        <label>列因子</label>
        <select v-model="colField" @change="compute">
          <option v-for="f in AVAILABLE_FIELDS" :key="f" :value="f">{{ f }}</option>
        </select>
      </div>
      <label class="filter-label">
        <input type="checkbox" v-model="significantOnly" /> 仅显著关联
      </label>
    </div>

    <div class="heatmap-body" ref="bodyRef" v-if="matrixData">
      <div class="hm-table">
        <div class="hm-row header">
          <div class="hm-cell corner"></div>
          <div v-for="cv in matrixData.colValues" :key="cv.value" class="hm-cell col-hd" :title="cv.value + ' (' + cv.count + ')'">
            {{ truncate(cv.value, 6) }}
          </div>
        </div>
        <div v-for="(rv, ri) in matrixData.rowValues" :key="rv.value" class="hm-row">
          <div class="hm-cell row-hd" :title="rv.value + ' (' + rv.count + ')'">
            {{ truncate(rv.value, 6) }}
          </div>
          <div
            v-for="(cell, ci) in displayMatrix[ri]"
            :key="ci"
            class="hm-cell data"
            :style="cellStyle(cell)"
            @mouseenter="hoverCell = { cell, x: $event.clientX, y: $event.clientY }"
            @mouseleave="hoverCell = null"
          >
            <span class="cell-icon" v-if="cell.isSignificant && cell.pmi > 0">&#9889;</span>
          </div>
        </div>
      </div>
      <div class="sample-hint" v-if="matrixData.totalDataCount > 0">
        基于 {{ matrixData.totalDataCount }} 起事故样本
      </div>
    </div>

    <div class="empty-state" v-else>
      <p>{{ visData.excelData.length === 0 ? '暂无数据，请先导入事故数据' : '请选择行列因子查看耦合热力图' }}</p>
    </div>

    <div class="tooltip" v-if="hoverCell" :style="tooltipPos">
      <div class="tt-title">{{ hoverCell.cell.rowValue }} &times; {{ hoverCell.cell.colValue }}</div>
      <div>PMI：<strong>{{ hoverCell.cell.pmi.toFixed(4) }}</strong></div>
      <div>Lift：{{ hoverCell.cell.liftRatio.toFixed(2) }}</div>
      <div>共现：{{ hoverCell.cell.bothCount }} 起</div>
      <div>平均严重度：{{ hoverCell.cell.avgSeverity }}</div>
      <div>显著关联：{{ hoverCell.cell.isSignificant ? '是' : '否' }}</div>
    </div>

    <div class="legend">
      <span>弱</span>
      <span v-for="s in 8" :key="s" class="lg-block" :style="{ background: pmiColor((s / 8) * maxPmi) }"></span>
      <span>强</span>
      <span class="lg-na">N/A</span>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { usevisData } from '@/stores/visData'

const AVAILABLE_FIELDS = ['工艺设备', '事故类型', '直接原因', '间接原因', '单元操作', '工艺操作', '运营阶段', '行业', '化工工艺']

const visData = usevisData()
const rowField = ref('工艺设备')
const colField = ref('事故类型')
const significantOnly = ref(false)
const matrixData = ref(null)
const hoverCell = ref(null)
const bodyRef = ref(null)

const maxPmi = computed(() => {
  if (!matrixData.value) return 1
  let max = 0
  matrixData.value.matrix.forEach(row => row.forEach(c => { if (c.pmi > max) max = c.pmi }))
  return max || 1
})

const displayMatrix = computed(() => {
  if (!matrixData.value) return []
  if (!significantOnly.value) return matrixData.value.matrix
  return matrixData.value.matrix.map(row =>
    row.map(c => ({ ...c, pmi: c.isSignificant ? c.pmi : 0 }))
  )
})

const tooltipPos = computed(() => {
  if (!hoverCell.value) return { display: 'none' }
  const x = Math.min(hoverCell.value.x + 12, window.innerWidth - 260)
  const y = Math.min(hoverCell.value.y + 12, window.innerHeight - 220)
  return { left: x + 'px', top: y + 'px' }
})

function truncate(str, len) {
  return str && str.length > len ? str.slice(0, len) + '…' : str || '—'
}

function pmiColor(pmi) {
  if (pmi <= 0) return '#f5f5f5'
  const t = Math.min(1, pmi / (maxPmi.value || 1))
  const r = 239
  const g = Math.round(236 + (66 - 236) * t)
  const b = Math.round(236 + (20 - 236) * t)
  return `rgb(${r},${g},${b})`
}

function cellStyle(cell) {
  if (!cell.isSignificant && significantOnly.value) {
    return { background: '#fafafa', opacity: 0.6 }
  }
  return { background: pmiColor(cell.pmi) }
}

function compute() {
  if (!rowField.value || !colField.value) {
    matrixData.value = null
    return
  }
  matrixData.value = visData.computeCouplingMatrix(rowField.value, colField.value, 6)
}

watch([() => visData.excelData.length, () => visData.csvData.length], () => {
  compute()
})

onMounted(() => {
  compute()
})
</script>

<style scoped>
.coupling-heatmap {
  padding: 12px;
  font-size: 12px;
  color: var(--s4j-text-primary);
  position: relative;
  overflow: hidden;
}
.controls {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.field-group {
  display: flex;
  align-items: center;
  gap: 4px;
}
.field-group label {
  font-size: 11px;
  color: var(--s4j-text-secondary);
  white-space: nowrap;
}
.field-group select {
  padding: 3px 6px;
  font-size: 12px;
  border: 1px solid var(--s4j-border);
  border-radius: 4px;
  max-width: 100px;
  background: var(--s4j-surface);
  color: var(--s4j-text-primary);
}
.filter-label {
  font-size: 11px;
  display: flex;
  align-items: center;
  gap: 3px;
  cursor: pointer;
  white-space: nowrap;
  color: var(--s4j-text-secondary);
}
.heatmap-body {
  position: relative;
}
.hm-table {
  display: inline-block;
  border-collapse: collapse;
}
.hm-row {
  display: flex;
}
.hm-row.header {
  position: sticky;
  top: 0;
  z-index: 2;
}
.hm-cell {
  width: 64px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--s4j-border);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  position: relative;
}
.hm-cell.corner {
  background: var(--s4j-surface-elevated);
  border-right: 2px solid var(--s4j-border);
  border-bottom: 2px solid var(--s4j-border);
}
.hm-cell.col-hd {
  background: var(--s4j-surface-elevated);
  font-weight: 600;
  color: #1976d2;
  border-bottom: 2px solid var(--s4j-border);
}
.hm-cell.row-hd {
  background: var(--s4j-surface-elevated);
  font-weight: 600;
  color: #1976d2;
  min-width: 60px;
  width: auto;
  padding: 0 4px;
  justify-content: flex-start;
  border-right: 2px solid var(--s4j-border);
}
.hm-cell.data {
  cursor: pointer;
  transition: opacity 0.15s;
}
.hm-cell.data:hover {
  opacity: 0.8;
  outline: 2px solid var(--s4j-accent);
  outline-offset: -2px;
  z-index: 1;
}
.cell-icon {
  font-size: 10px;
  line-height: 1;
}
.sample-hint {
  margin-top: 6px;
  font-size: 10px;
  color: var(--s4j-text-muted);
}
.empty-state {
  text-align: center;
  color: var(--s4j-text-muted);
  padding: 40px 0;
}
.tooltip {
  position: fixed;
  z-index: var(--z-index-content-overlay);
  background: var(--s4j-surface-elevated);
  border: 1px solid var(--s4j-border);
  border-radius: 6px;
  padding: 10px 14px;
  box-shadow: 0 4px 16px rgba(0,0,0,0.35);
  font-size: 12px;
  line-height: 1.6;
  min-width: 180px;
  pointer-events: none;
  color: var(--s4j-text-primary);
}
.tt-title {
  font-weight: 700;
  font-size: 13px;
  margin-bottom: 4px;
  color: #1976d2;
  border-bottom: 1px solid var(--s4j-border);
  padding-bottom: 3px;
}
.legend {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-top: 8px;
  font-size: 10px;
  color: var(--s4j-text-secondary);
}
.lg-block {
  width: 14px;
  height: 14px;
  border: 1px solid var(--s4j-border);
}
.lg-na {
  margin-left: 8px;
  padding: 1px 6px;
  background: var(--s4j-surface-elevated);
  border: 1px solid var(--s4j-border);
  border-radius: 2px;
}
</style>
