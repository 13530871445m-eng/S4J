<script setup>
import { computed, ref } from 'vue'
import S4jSkeleton from '@/components/ui/S4jSkeleton.vue'
import S4jButton from '@/components/ui/S4jButton.vue'
import S4jMetricCard from '@/components/ui/S4jMetricCard.vue'
import S4jEmptyState from '@/components/ui/S4jEmptyState.vue'
import { fetchTrendForecast } from '@/services/backendApi.js'

const props = defineProps({
  summary: { type: Object, default: null },
  groups: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' }
})

const emit = defineEmits(['select-accident', 'retry'])

const distribution = computed(() => props.summary?.riskDistribution || [])
const yearlyTrend = computed(() => props.summary?.yearlyTrend || [])
const topAccidents = computed(() => props.summary?.topAccidents || [])
const matrix = computed(() => props.summary?.riskMatrix || { rows: [], columns: [], cells: [] })
const coverage = computed(() => props.summary?.accimapCoverage || {})
const selectedMatrixCellKey = ref('')
const selectedYear = ref(null)
const hoveredYear = ref(null)
const selectedYearRecord = computed(() => yearlyTrend.value.find((item) => item.year === selectedYear.value) || null)
const forecastLoading = ref(false)
const forecastError = ref('')
const forecast = ref(null)
const forecastLines = computed(() => {
  const projections = Array.isArray(forecast.value?.projections) ? forecast.value.projections : []
  return projections.slice(0, 3).map((item) => `${item.year} 年 ${item.count ?? '—'} 起`)
})
const forecastMethod = computed(() => forecast.value?.trend_method || forecast.value?.status || 'trend')

async function runForecast() {
  const years = yearlyTrend.value.map((item) => item.year)
  const counts = yearlyTrend.value.map((item) => item.count)
  if (years.length < 2) {
    forecastError.value = '年度样本不足，无法做趋势外推。'
    return
  }
  forecastLoading.value = true
  forecastError.value = ''
  try {
    forecast.value = await fetchTrendForecast({ years, counts, steps: 3 })
  } catch (cause) {
    forecastError.value = cause?.message || '趋势预测失败'
  } finally {
    forecastLoading.value = false
  }
}

function matrixCell(row, column) {
  return matrix.value.cells?.find((cell) => cell.row === row && cell.column === column) || null
}

function matrixCount(row, column) {
  return matrixCell(row, column)?.count || 0
}

function matrixMaxCount() {
  return Math.max(...(matrix.value.cells || []).map((item) => Number(item.count) || 0), 1)
}

/** 事故等级列 → 风险四级色令牌（GB6441 语义） */
function gradeTokenVar(column) {
  const name = String(column || '')
  if (name.includes('特别重大')) return 'var(--risk-extreme)'
  if (name.includes('重大')) return 'var(--risk-high)'
  if (name.includes('较大')) return 'var(--risk-medium)'
  return 'var(--risk-low)'
}

function matrixCellStyle(row, column) {
  const cell = matrixCell(row, column)
  const count = Number(cell?.count) || 0
  if (!count) {
    return {
      backgroundColor: 'var(--s4j-surface-overlay)',
      borderColor: 'var(--s4j-border)'
    }
  }
  // 颜色跟随事故数占比（而非死亡总量），避免单格因死亡多被压成深色块而掩盖真实分布
  const ratio = Math.min(1, count / matrixMaxCount())
  const grade = gradeTokenVar(column)
  return {
    backgroundColor: `color-mix(in srgb, ${grade} ${Math.round(18 + ratio * 62)}%, transparent)`,
    borderColor: `color-mix(in srgb, ${grade} 55%, transparent)`
  }
}

function matrixCellTooltip(row, column) {
  const cell = matrixCell(row, column)
  return [
    `事故类别：${row}`,
    `事故等级：${column}`,
    `事故数：${cell?.count ?? 0}`,
    `死亡人数：${cell?.totalDeaths ?? 0}`,
    `受伤人数：${cell?.totalInjuries ?? 0}`,
    `平均死亡：${cell?.avgDeaths ?? 0}`
  ].join('\n')
}

const selectedMatrixCell = computed(() => {
  const [row, column] = selectedMatrixCellKey.value.split('::')
  return row && column ? matrixCell(row, column) : null
})

function matrixItems(cell) {
  if (Array.isArray(cell?.items) && cell.items.length) return cell.items
  return (cell?.accidentIds || []).map((id) => ({ id, accidentName: `事故 ${id}`, accidentType: '未分类' }))
}

function selectMatrixCell(row, column) {
  selectedMatrixCellKey.value = `${row}::${column}`
  const cell = matrixCell(row, column)
  if (cell?.count === 1 && cell.accidentIds?.[0]) selectAccident(cell.accidentIds[0])
}

function selectMatrixAccident(id) {
  selectAccident(id)
}

function clearMatrixSelection() {
  selectedMatrixCellKey.value = ''
}

function distributionColor(item) {
  return item?.color || 'var(--s4j-text-muted)'
}

function selectAccident(id) {
  emit('select-accident', String(id))
}

function selectYear(item) {
  selectedYear.value = selectedYear.value === item.year ? null : item.year
}

function riskBadgeClass(level) {
  const name = String(level || '')
  if (name.includes('特别重大') || name.includes('重大')) return 'extreme'
  if (name.includes('较大')) return 'high'
  if (name.includes('一般')) return 'medium'
  return 'low'
}
</script>

<template>
  <section class="risk-cockpit" aria-label="历史风险态势">
    <header class="risk-cockpit__header">
      <div>
        <span class="eyebrow"><span class="instrument-code">RISK-01</span>历史事故库 · 数据库统计</span>
        <h2>历史风险态势</h2>
        <p>当前为历史分析模式；接入现场遥测后，在线监测将单独显示数据源和质量状态。</p>
      </div>
      <span class="source-badge">历史分析</span>
    </header>

    <div v-if="loading" class="risk-cockpit__state cockpit-skeleton" aria-busy="true">
      <p class="sr-only">正在汇总历史风险数据…</p>
      <S4jSkeleton v-for="card in 4" :key="card" type="card" :rows="1" />
      <S4jSkeleton type="text" :rows="4" />
      <S4jSkeleton type="text" :rows="4" />
    </div>
    <div v-else-if="error" class="risk-cockpit__state error" role="alert">
      <strong>历史风险态势加载失败</strong>
      <span>{{ error }}</span>
      <S4jButton size="sm" variant="primary" @click="emit('retry')">重新加载</S4jButton>
    </div>

    <template v-else-if="summary">
      <div class="metric-grid">
        <S4jMetricCard :value="summary.sampleCount ?? 0" label="历史事故样本" hint="来自 accidents 表" />
        <S4jMetricCard :value="summary.deaths ?? 0" label="死亡人数" hint="历史记录汇总" />
        <S4jMetricCard :value="summary.injuries ?? 0" label="受伤人数" hint="历史记录汇总" />
        <S4jMetricCard :value="`${coverage.completeRate ?? 0}%`" label="AcciMap 覆盖率" :hint="`${coverage.completeCount ?? 0} 条达到四层以上`" accent />
      </div>

      <div class="risk-cockpit__grid">
        <section class="panel trend-panel">
          <header><h2>年度风险趋势</h2><span>历史趋势，不代表实时变化</span></header>
          <div v-if="yearlyTrend.length" class="trend-chart">
            <div class="trend-guides" aria-hidden="true"><span>100</span><span>50</span><span>0</span></div>
            <div class="trend-bars" aria-label="年度风险趋势图">
              <button
                v-for="item in yearlyTrend"
                :key="item.year"
                type="button"
                class="trend-bar"
                :aria-label="`${item.year} 年，${item.count} 起事故，平均风险分 ${item.averageRiskScore ?? '—'}`"
                :aria-pressed="selectedYear === item.year"
                @click="selectYear(item)"
                @mouseenter="hoveredYear = item"
                @mouseleave="hoveredYear = null"
                @focus="hoveredYear = item"
                @blur="hoveredYear = null"
              >
                <div class="trend-bar__value" :style="{ height: `${Math.max(8, Math.min(100, item.averageRiskScore || 0))}%` }" />
                <span aria-hidden="true">{{ String(item.year).slice(-2) }}</span>
                <span class="sr-only">{{ item.year }}</span>
              </button>
            </div>
            <p v-if="hoveredYear" class="trend-card" role="status">{{ hoveredYear.year }} 年 · {{ hoveredYear.count }} 起事故 · 平均风险分 {{ hoveredYear.averageRiskScore ?? '—' }}</p>
            <p v-else-if="selectedYear" class="trend-card" role="status">已选中 {{ selectedYear }} 年 · {{ selectedYearRecord?.count ?? 0 }} 起事故。可用顶部的设备关键词和风险等级继续筛选。</p>
          </div>
          <p v-else class="empty-note">暂无可解析年份的历史记录。</p>
          <div class="trend-forecast">
            <S4jButton size="sm" :disabled="forecastLoading || yearlyTrend.length < 2" @click="runForecast">
              {{ forecastLoading ? '正在外推…' : '外推未来 3 年事故起数' }}
            </S4jButton>
            <p v-if="forecastError" role="alert">{{ forecastError }}</p>
            <p v-else-if="forecast" class="trend-card" role="status">
              方法 {{ forecastMethod }}。
              预测值是历史计数外推，不是发生概率。
              {{ forecastLines.join('；') || '暂无可用外推点' }}
            </p>
          </div>
        </section>

        <section class="panel distribution-panel">
          <header><h2>事故等级分布</h2><span>按国务院令第493号汇总 · 推测记录：{{ summary.accidentGradeInferenceCount ?? 0 }} 条</span></header>
          <div class="distribution-list">
            <div v-for="item in distribution" :key="item.level" class="distribution-row">
              <span class="distribution-label"><i class="distribution-swatch" :style="{ backgroundColor: distributionColor(item) }" />{{ item.level }}</span>
              <div class="distribution-track"><i :style="{ width: `${item.percentage || 0}%`, backgroundColor: distributionColor(item) }" /></div>
              <b>{{ item.count }}<small>{{ item.percentage || 0 }}%</small></b>
            </div>
          </div>
        </section>
      </div>

      <div class="risk-cockpit__grid lower">
        <section class="panel matrix-panel">
          <header><h2>GB 6441 事故类别 × 等级分布</h2><span>GB 6441-2025 大类聚合（8 类）+ 国务院令第493号</span></header>
          <div v-if="matrix.rows.length && matrix.columns.length" class="matrix-legend" aria-hidden="true"><span>低频</span><i></i><span>高频</span></div>
          <div v-if="matrix.rows.length && matrix.columns.length" class="risk-matrix" :style="{ gridTemplateColumns: `minmax(90px, auto) repeat(${matrix.columns.length}, minmax(42px, 1fr))` }">
            <div class="risk-matrix__corner" />
            <span v-for="column in matrix.columns" :key="`column-${column}`" class="risk-matrix__axis">{{ column }}</span>
            <template v-for="row in matrix.rows" :key="`row-${row}`">
              <span class="risk-matrix__axis risk-matrix__row">{{ row }}</span>
              <button v-for="column in matrix.columns" :key="`${row}-${column}`" :data-matrix-cell="`${row}-${column}`" type="button" :class="['risk-matrix__cell', { selected: selectedMatrixCellKey === `${row}::${column}` }]" :style="matrixCellStyle(row, column)" :title="matrixCellTooltip(row, column)" :aria-pressed="selectedMatrixCellKey === `${row}::${column}`" @click="selectMatrixCell(row, column)">
                {{ matrixCount(row, column) }}
              </button>
            </template>
          </div>
          <p v-else class="empty-note">暂无风险矩阵数据。</p>
          <div v-if="selectedMatrixCell && selectedMatrixCell.count > 1" class="matrix-drilldown" data-matrix-drilldown>
            <header><strong>{{ selectedMatrixCell.row }} × {{ selectedMatrixCell.column }}</strong><button type="button" @click="clearMatrixSelection">收起</button></header>
            <p>该单元包含 {{ selectedMatrixCell.count }} 起事故，请选择要查看的记录。</p>
            <div class="matrix-drilldown__list">
              <button v-for="item in matrixItems(selectedMatrixCell)" :key="item.id" :data-matrix-accident-id="item.id" type="button" @click="selectMatrixAccident(item.id)">
                <strong>{{ item.accidentName }}</strong><span>{{ item.accidentType }} · {{ item.riskLevel || item.standardRiskLevel || '未分类' }}</span>
              </button>
            </div>
          </div>
        </section>

        <section class="panel ranking-panel">
          <header><h2>重点事故排行</h2><span>点击进入单事故分析</span></header>
          <div v-if="topAccidents.length" class="ranking-list">
            <button v-for="(accident, index) in topAccidents" :key="accident.id" :data-accident-id="accident.id" type="button" class="ranking-row" @click="selectAccident(accident.id)">
              <span class="ranking-index">{{ index + 1 }}</span>
              <span class="ranking-main"><strong>{{ accident.accidentName }}</strong><small>{{ accident.accidentType }} · {{ accident.accimapLayerCount ?? 0 }} 层证据</small></span>
              <b :class="['ranking-badge', riskBadgeClass(accident.riskLevel)]">{{ accident.riskLevel }}</b>
            </button>
          </div>
          <p v-else class="empty-note">暂无重点事故。</p>
        </section>
      </div>
    </template>

    <S4jEmptyState v-else class="risk-cockpit__state" icon="" title="暂无历史风险数据" />
  </section>
</template>

<style scoped>
.risk-cockpit { min-height: 100%; padding: 22px; color: var(--s4j-text-primary); background: var(--s4j-bg); }
.risk-cockpit__header { display:flex; align-items:flex-start; justify-content:space-between; gap:18px; margin-bottom:18px; }
/* 仪表编号标签（§1.4）：等宽大写 + 字距 */
.eyebrow { display:inline-flex; align-items:center; gap:8px; color:var(--s4j-text-secondary); font-size:var(--s4j-text-sm); }
.instrument-code { padding:2px 7px; border:1px solid var(--s4j-border); border-radius:4px; font-family:var(--s4j-font-mono); font-size:var(--s4j-text-xs); font-weight:var(--s4j-font-weight-medium); letter-spacing:.08em; color:var(--s4j-instrument-label); }
.risk-cockpit h2 { margin:2px 0; font-size:var(--s4j-text-lg); font-weight:var(--s4j-font-weight-bold); letter-spacing:-0.01em; }
.risk-cockpit__header p { margin:0; color:var(--s4j-text-secondary); font-size:var(--s4j-text-base); }
.source-badge { padding:7px 10px; border:1px solid color-mix(in srgb, var(--s4j-accent) 38%, transparent); border-radius:999px; color:var(--s4j-accent); background:var(--s4j-accent-bg); font-size:var(--s4j-text-sm); white-space:nowrap; }
.risk-cockpit__state { min-height:300px; display:grid; place-content:center; gap:8px; text-align:center; color:var(--s4j-text-secondary); }.risk-cockpit__state.error { color:var(--risk-high); }.risk-cockpit__state :deep(.s4j-button) { justify-self:center; margin-top:4px; }
.sr-only { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); border:0; }
.cockpit-skeleton { position:relative; width:100%; place-content:start; grid-template-columns:repeat(4,minmax(0,1fr)); text-align:left; }
.cockpit-skeleton :deep(.s4j-skeleton:nth-child(n+6)) { grid-column:span 2; }
.metric-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin-bottom:12px; }
.risk-cockpit__grid { display:grid; grid-template-columns:1.2fr 1fr; gap:12px; margin-bottom:12px; }.risk-cockpit__grid.lower { grid-template-columns:1fr 1.2fr; }
.panel { min-width:0; padding:14px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-panel); background:var(--s4j-surface-overlay); box-shadow:inset 0 1px 0 var(--s4j-highlight-line); }
.panel header { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:12px; }
.panel h2 { margin:0; font-size:var(--s4j-text-md); font-weight:var(--s4j-font-weight-bold); }
.panel header span { color:var(--s4j-text-secondary); font-size:var(--s4j-text-xs); }
/* 年度趋势：柱状 + 底部刻度尺细线 */
.trend-bars { min-width:0; min-height:165px; display:flex; align-items:end; gap:clamp(3px,.65vw,8px); overflow-x:auto; overflow-y:hidden; padding:8px 8px 22px; border-bottom:1px solid var(--s4j-border-strong); scrollbar-width:thin; background:repeating-linear-gradient(90deg, transparent 0, transparent 47px, var(--s4j-surface-overlay) 47px, var(--s4j-surface-overlay) 48px); }
.trend-bar { flex:1 1 22px; min-width:22px; height:145px; display:flex; flex-direction:column; justify-content:end; align-items:center; gap:6px; color:var(--s4j-text-secondary); font-size:var(--s4j-text-xs); }
.trend-bar > span { max-width:100%; overflow:hidden; white-space:nowrap; line-height:1; font-family:var(--s4j-font-mono); font-variant-numeric:tabular-nums; }
.trend-bar__value { width:min(34px,70%); min-height:8px; border-radius:4px 4px 0 0; background:var(--s4j-accent); box-shadow:inset 0 1px 0 var(--s4j-highlight-line); transition:height var(--s4j-duration-normal) var(--s4j-ease-expo); }
.empty-note { margin:0; padding:30px 0; color:var(--s4j-text-secondary); text-align:center; font-size:var(--s4j-text-base); }
.distribution-list { display:grid; gap:13px; padding-top:8px; }
.distribution-row { display:grid; grid-template-columns:116px 1fr 58px; align-items:center; gap:9px; color:var(--s4j-text-soft); font-size:var(--s4j-text-sm); }
.distribution-label { display:flex; align-items:center; gap:6px; min-width:0; }
.distribution-swatch { flex:0 0 9px; width:9px; height:9px; border-radius:50%; box-shadow:0 0 0 2px var(--s4j-surface-overlay-strong); }
.distribution-row b { color:var(--s4j-text-primary); text-align:right; font-family:var(--s4j-font-mono); font-variant-numeric:tabular-nums; }
.distribution-row b small { display:block; margin-top:2px; color:var(--s4j-text-secondary); font-size:var(--s4j-text-xs); font-weight:400; }
.distribution-track { height:10px; overflow:hidden; border-radius:999px; background:var(--s4j-surface-overlay-strong); }
.distribution-track i { display:block; height:100%; min-width:2px; border-radius:inherit; transition:width var(--s4j-duration-normal) var(--s4j-ease-expo); }
.risk-matrix { display:grid; gap:5px; align-items:center; overflow-x:auto; }
.risk-matrix__corner { height:20px; }
.risk-matrix__axis { color:var(--s4j-text-secondary); font-size:var(--s4j-text-xs); text-align:center; white-space:normal; word-break:keep-all; line-height:1.2; }
.risk-matrix__cell { min-height:42px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); color:var(--s4j-text-primary); font-family:var(--s4j-font-mono); font-size:var(--s4j-text-sm); font-variant-numeric:tabular-nums; cursor:pointer; transition:filter var(--s4j-duration-fast) var(--s4j-ease-expo), border-color var(--s4j-duration-fast) var(--s4j-ease-expo), transform var(--s4j-duration-fast) var(--s4j-ease-expo); }
.risk-matrix__cell:hover,.risk-matrix__cell:focus-visible { border-color:var(--s4j-accent)!important; outline:none; transform:translateY(-1px); filter:brightness(1.18); }
.matrix-drilldown { margin-top:12px; padding:10px; border:1px solid color-mix(in srgb, var(--s4j-accent) 28%, transparent); border-radius:var(--s4j-radius-card); background:var(--s4j-accent-bg); }
.matrix-drilldown>header { margin-bottom:6px; }
.matrix-drilldown>header button { min-height:28px; padding:3px 8px; border:1px solid var(--s4j-border-strong); border-radius:var(--s4j-radius-control); color:var(--s4j-text-secondary); background:transparent; cursor:pointer; }
.matrix-drilldown p { margin:0 0 8px; color:var(--s4j-text-secondary); font-size:var(--s4j-text-xs); }
.matrix-drilldown__list { display:grid; max-height:220px; gap:5px; overflow:auto; }
.matrix-drilldown__list button { display:grid; gap:2px; padding:7px 8px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); color:var(--s4j-text-primary); background:var(--s4j-surface-overlay); text-align:left; cursor:pointer; transition:border-color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo); }
.matrix-drilldown__list button:hover,.matrix-drilldown__list button:focus-visible { border-color:var(--s4j-accent); outline:none; background:var(--s4j-surface-overlay-strong); }
.matrix-drilldown__list span { color:var(--s4j-text-secondary); font-size:var(--s4j-text-xs); }
.ranking-list { display:grid; gap:6px; }
.ranking-row { width:100%; display:grid; grid-template-columns:26px 1fr auto; gap:9px; align-items:center; padding:9px 7px; border:1px solid transparent; border-radius:var(--s4j-radius-control); color:var(--s4j-text-primary); background:transparent; text-align:left; cursor:pointer; transition:border-color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo); }
.ranking-row:hover,.ranking-row:focus-visible { border-color:color-mix(in srgb, var(--s4j-accent) 38%, transparent); background:var(--s4j-accent-bg); outline:none; }
.ranking-index { color:var(--s4j-accent); font-family:var(--s4j-font-mono); font-size:var(--s4j-text-sm); }
.ranking-main strong,.ranking-main small { display:block; }
.ranking-main strong { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:var(--s4j-text-base); }
.ranking-main small { margin-top:3px; color:var(--s4j-text-secondary); font-size:var(--s4j-text-xs); }
.ranking-badge { font-size:var(--s4j-text-sm); white-space:nowrap; }.ranking-badge.low { color:var(--risk-low); }.ranking-badge.medium { color:var(--risk-medium); }.ranking-badge.high { color:var(--risk-high); }.ranking-badge.extreme { color:var(--risk-extreme); }
.trend-chart { display:grid; grid-template-columns:28px minmax(0,1fr); gap:6px; }.trend-guides { display:flex; flex-direction:column; justify-content:space-between; height:145px; color:var(--s4j-text-muted); font-family:var(--s4j-font-mono); font-size:var(--s4j-text-xs); }.trend-card { grid-column:1 / -1; margin:0; color:var(--s4j-text-secondary); font-size:var(--s4j-text-base); }.trend-bar { border:0; background:transparent; cursor:pointer; }.trend-bar[aria-pressed="true"] .trend-bar__value { outline:2px solid var(--s4j-accent); outline-offset:2px; }
.trend-forecast { margin-top:10px; display:grid; gap:8px; }
.matrix-legend { display:flex; align-items:center; gap:8px; margin-bottom:8px; color:var(--s4j-text-secondary); font-size:var(--s4j-text-sm); }.matrix-legend i { width:96px; height:8px; border-radius:999px; background:linear-gradient(90deg, color-mix(in srgb, var(--s4j-accent) 16%, transparent), var(--s4j-accent)); }.risk-matrix__cell.selected { outline:2px solid var(--s4j-accent); outline-offset:1px; }
@media (max-width: 720px) { .risk-matrix__row { position:sticky; left:0; z-index:1; background:var(--s4j-surface); } }
@media (max-width: 1080px) { .metric-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }.risk-cockpit__grid,.risk-cockpit__grid.lower { grid-template-columns:1fr; } }
@media (max-width: 720px) { .risk-cockpit { padding:14px; }.risk-cockpit__header { display:block; }.source-badge { display:inline-block; margin-top:10px; }.metric-grid { grid-template-columns:1fr 1fr; }.distribution-row { grid-template-columns:104px 1fr 50px; } }
</style>
