<script setup>
import { computed, ref, toRef, watch } from 'vue'
import { useDialogA11y } from '@/composables/useDialogA11y.js'
import AccimapWaterfall from '@/components/analysis/AccimapWaterfall.vue'
import S4jPanel from '@/components/ui/S4jPanel.vue'
import S4jSkeleton from '@/components/ui/S4jSkeleton.vue'
import {
  ANALYSIS_SOURCE_LABELS,
  TELEMETRY_SOURCE_LABELS,
  TRACE_METHOD_LABELS,
  displayLabel
} from '@/config/workbenchDisplayText.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  bundle: { type: Object, default: null },
  preview: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  exporting: { type: Boolean, default: false }
})

const emit = defineEmits(['close', 'open-graph', 'export', 'edit-archive'])
const activeTab = ref('analysis')
const drawerRef = ref(null)
const drawerTitle = computed(() => displayAccident.value?.accidentName || '统一分析结果')

useDialogA11y({
  openRef: toRef(props, 'open'),
  containerRef: drawerRef,
  onClose: () => emit('close'),
  initialFocusSelector: '.close-button'
})

const tabs = [
  { key: 'analysis', label: '事故分析' },
  { key: 'warning', label: '监测预警' },
  { key: 'trace', label: '事故溯源' },
  { key: 'prediction', label: '后果预测' }
]

const STATUS_TEXT = Object.freeze({
  qualified: '已通过验证',
  research: '研究状态',
  'data-insufficient': '数据不足',
  disabled: '已禁用',
  partial: '部分完成',
  failed: '分析失败',
  fallback: '本地研究级降级结果',
  pending: '等待验证'
})

const MISSING_TEXT = Object.freeze({
  'normal-operation-samples': '正常运行样本',
  'exposure-duration': '设备暴露时长',
  'timestamped-conditions': '带时间戳的工况',
  'alarm-history': '报警历史',
  'maintenance-history': '检维修记录',
  'near-miss-events': '未遂事件',
  'prediction-window': '明确预测时间窗'
})

const displayAccident = computed(() => props.bundle?.accident?.id ? props.bundle.accident : (props.preview || null))
const retrievalPending = computed(() => props.bundle?.trace?.retrieval?.status === 'pending' || props.bundle?.prediction?.status === 'pending')
const resultStatus = computed(() => props.bundle?.meta?.resultStatus || props.bundle?.analysis?.status || 'research')
const resultStatusText = computed(() => STATUS_TEXT[resultStatus.value] || String(resultStatus.value || '未说明'))
const snapshot = computed(() => props.bundle?.warning?.snapshot || null)
const warningSignals = computed(() => snapshot.value?.signals || props.bundle?.warning?.sensors || [])
const activeLimitations = computed(() => {
  const moduleLimitations = props.bundle?.[activeTab.value]?.limitations || []
  return [...new Set([...moduleLimitations, ...(props.bundle?.limitations || [])].filter(Boolean))]
})

function statusText(status) {
  return STATUS_TEXT[status] || String(status || '未说明')
}

function sourceText(sourceType) {
  return displayLabel(TELEMETRY_SOURCE_LABELS, sourceType, '数据来源待确认')
}

function qualityText(quality) {
  return { good: '良好', degraded: '降级', stale: '过期', invalid: '无效' }[quality] || '未说明'
}

function analysisSourceText(source) {
  return displayLabel(ANALYSIS_SOURCE_LABELS, source, '未说明')
}

function traceMethodText(method) {
  return displayLabel(TRACE_METHOD_LABELS, method, '未提供')
}

const retrievalMethodText = computed(() => {
  const method = props.bundle?.trace?.retrieval?.method
  if (method === 'bm25+sbert+structured') return '词面、语义和结构化混合检索'
  if (method === 'bm25+structured') return '词面和结构化检索'
  if (method === 'deferred' || method === 'pending') return '进行中的检索'
  return '历史案例检索'
})

function formatShare(value) {
  const number = Number(value)
  return Number.isFinite(number) ? `${(number * 100).toFixed(1)}%` : '—'
}

function intervalText(interval) {
  if (!interval) return '区间未提供'
  const lower = Array.isArray(interval) ? interval[0] : interval.lower
  const upper = Array.isArray(interval) ? interval[1] : interval.upper
  return `${formatShare(lower)}–${formatShare(upper)}`
}

function scoreText(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number.toFixed(2) : '—'
}

function rangeText(summary) {
  if (!summary || summary.mean == null) return '无记录'
  if (summary.min === summary.max) return String(summary.mean)
  return `${summary.min}–${summary.max}，均值 ${summary.mean}`
}

function factorText(items = []) {
  return items.map((item) => `${item.value}（${item.count}）`).join('、')
}

// v1.2（C2）：风险矩阵 5×5 网格 helper
const MATRIX_ROW_LABELS = ['轻微', '一般', '较大', '严重', '灾难']
const MATRIX_LEVELS = [
  ['Low', 'Low', 'Medium', 'Medium', 'High'],
  ['Low', 'Medium', 'Medium', 'High', 'High'],
  ['Medium', 'Medium', 'High', 'High', 'Extreme'],
  ['Medium', 'High', 'High', 'Extreme', 'Extreme'],
  ['High', 'High', 'Extreme', 'Extreme', 'Catastrophic']
]
function matrixRowLabel(row) {
  return MATRIX_ROW_LABELS[row - 1] || `L${row}`
}
function matrixCellLevel(row, col) {
  return MATRIX_LEVELS[row - 1]?.[col - 1] || ''
}

watch(() => props.bundle?.accident?.id, () => { activeTab.value = 'analysis' })
</script>

<template>
  <Transition name="result-drawer-anim">
    <div v-if="open" class="result-drawer-layer" @click.self="emit('close')">
      <aside ref="drawerRef" class="result-drawer" role="dialog" aria-modal="true" :aria-label="drawerTitle">
        <header class="drawer-header">
          <div class="drawer-title">
            <span class="eyebrow">事故 {{ displayAccident?.id || '—' }}</span>
            <h2 :title="displayAccident?.accidentName">{{ displayAccident?.accidentName || '正在准备分析结果' }}</h2>
            <p>{{ displayAccident?.accidentType || '未分类' }}</p>
          </div>
          <div class="header-actions">
            <button v-if="bundle?.trace?.graph" data-open-graph class="action-accent" type="button" @click="emit('open-graph')">因果图</button>
            <button type="button" @click="emit('edit-archive')">档案闭环</button>
            <button class="action-primary" type="button" :disabled="retrievalPending || exporting" @click="emit('export')">{{ exporting ? '正在导出…' : (retrievalPending ? '检索完成后导出' : '导出') }}</button>
            <button class="close-button" type="button" aria-label="关闭" @click="emit('close')">×</button>
          </div>
        </header>

        <div class="source-strip" aria-label="结果来源与状态">
          <span><b>数据来源</b>{{ analysisSourceText(bundle?.meta?.source || bundle?.analysis?.source) }}</span>
          <span><b>算法版本</b>{{ bundle?.meta?.algorithmVersion || bundle?.analysis?.algorithmVersion || '—' }}</span>
          <span :class="['verification', resultStatus]"><b>验证状态</b>{{ resultStatusText }}</span>
        </div>

        <nav class="result-tabs" aria-label="分析结果切换">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            data-result-tab
            type="button"
            :class="{ active: activeTab === tab.key }"
            @click="activeTab = tab.key"
          >{{ tab.label }}</button>
        </nav>

        <div class="drawer-body">
          <div v-if="loading && !bundle" class="drawer-loading">
            <p>四项基础分析正在准备…</p>
            <S4jSkeleton type="card" :rows="2" />
            <S4jSkeleton type="text" :rows="4" />
          </div>

          <template v-else-if="bundle">
            <ol class="evidence-chain" aria-label="证据链">
              <li>现场事实</li>
              <li>AcciMap 层级</li>
              <li>{{ retrievalPending ? '相似案例检索中' : '相似案例' }}</li>
              <li>{{ bundle.prediction?.status === 'pending' ? '后果分布待补' : '后果分布' }}</li>
            </ol>
            <p class="chain-note">这条链用于历史案例复盘。交互式屏障和预警推演在安全场景中继续。设备发生概率仍按运行数据门槛单独判断，历史案例不能代替正常运行样本。</p>

            <section v-if="activeTab === 'analysis'" class="result-section">
              <h3>结论</h3>
              <div class="metric-grid two-columns">
                <div><strong>{{ bundle.analysis?.severityIndex ?? bundle.analysis?.riskScore ?? '—' }}</strong><span>严重程度指数</span></div>
                <div><strong>{{ bundle.analysis?.riskLevel || '—' }}</strong><span>风险等级</span></div>
              </div>
              <ul v-if="bundle.analysis?.keyFactors?.length" class="factor-list">
                <li v-for="factor in bundle.analysis.keyFactors" :key="factor">{{ factor }}</li>
              </ul>

              <!-- v1.2（C2 + U7）：CCPS 主评 + 矩阵定位双卡片，放在现有滚动区内，不做新 fixed 浮层 -->
              <div v-if="bundle.analysis?.ccpsAssessment" class="risk-dual-card">
                <S4jPanel compact class="risk-card risk-card--ccps" :style="{ '--ccps-color': bundle.analysis.ccpsAssessment.color }">
                  <template #title>
                    <span class="risk-card__eyebrow">主评 · CCPS 四级后果分级</span>
                    <h4>{{ bundle.analysis.ccpsAssessment.label }}</h4>
                  </template>
                  <div class="risk-card__body">
                    <div class="risk-card__score">
                      <strong>{{ bundle.analysis.ccpsAssessment.score }}</strong>
                      <span>分数（0-100）</span>
                    </div>
                    <dl class="risk-card__breakdown">
                      <div><dt>死亡</dt><dd>{{ bundle.analysis.ccpsAssessment.breakdown?.deaths ?? 0 }} 人</dd></div>
                      <div><dt>受伤</dt><dd>{{ bundle.analysis.ccpsAssessment.breakdown?.injuries ?? 0 }} 人</dd></div>
                      <div><dt>经济损失</dt><dd>{{ bundle.analysis.ccpsAssessment.breakdown?.loss ?? 0 }} 万元</dd></div>
                    </dl>
                  </div>
                  <template #footer>
                    <small>依据：CCPS Guidelines for CPQRA (2000) + GB 18218-2018</small>
                  </template>
                </S4jPanel>

                <S4jPanel compact class="risk-card risk-card--matrix" v-if="bundle.analysis?.matrixPosition">
                  <template #title>
                    <span class="risk-card__eyebrow">定位 · CCPS LOPA 5×5 风险矩阵</span>
                    <h4>{{ bundle.analysis.matrixPosition.level }} 级 · {{ bundle.analysis.matrixPosition.band }}</h4>
                  </template>
                  <div class="risk-card__body">
                    <div class="matrix-grid" :aria-label="`风险矩阵定位：行 ${bundle.analysis.matrixPosition.rowLabel}，列 ${bundle.analysis.matrixPosition.colLabel}`">
                      <div class="matrix-cell matrix-corner">严重度 \ 概率</div>
                      <div class="matrix-cell matrix-col-header">极不可能</div>
                      <div class="matrix-cell matrix-col-header">不太可能</div>
                      <div class="matrix-cell matrix-col-header">偶尔</div>
                      <div class="matrix-cell matrix-col-header">可能</div>
                      <div class="matrix-cell matrix-col-header">频繁</div>
                      <template v-for="row in 5" :key="`row-${row}`">
                        <div class="matrix-cell matrix-row-header">{{ matrixRowLabel(row) }}</div>
                        <div
                          v-for="col in 5"
                          :key="`cell-${row}-${col}`"
                          :class="['matrix-cell', { 'matrix-cell--active': bundle.analysis.matrixPosition.rowId === row && bundle.analysis.matrixPosition.colId === col }]"
                        >{{ matrixCellLevel(row, col) }}</div>
                      </template>
                    </div>
                    <dl class="risk-card__breakdown">
                      <div><dt>风险分值</dt><dd>{{ bundle.analysis.matrixPosition.riskScore }} / 25</dd></div>
                      <div><dt>容忍带</dt><dd>{{ bundle.analysis.matrixPosition.band }}</dd></div>
                    </dl>
                  </div>
                  <template #footer>
                    <small>{{ bundle.analysis.matrixPosition.bandAction }}</small>
                  </template>
                </S4jPanel>
              </div>

              <h3>证据</h3>
              <div v-for="evidence in bundle.analysis?.evidence || []" :key="evidence.id || evidence.sourceRef || evidence.sourceField" class="evidence-row">
                <span>{{ evidence.sourceField || '证据字段' }}</span>
                <p>{{ evidence.text || evidence.value || '—' }}<small>{{ evidence.sourceRef || '来源未登记' }}</small></p>
              </div>
              <p v-if="!bundle.analysis?.evidence?.length" class="empty-state">暂无可展示证据。</p>
            </section>

            <section v-else-if="activeTab === 'warning'" class="result-section">
              <h3>结论</h3>
              <div class="simulation-banner">
                <strong>{{ sourceText(snapshot?.sourceType || bundle.warning?.source) }}</strong>
                <span>数据质量：{{ qualityText(snapshot?.quality) }} · 场景 {{ snapshot?.scenarioId || '未提供' }} · 种子 {{ snapshot?.seed ?? '未提供' }}</span>
                <small>生成时间 {{ snapshot?.generatedAt || snapshot?.timestamp || '未提供' }}</small>
              </div>

              <h3>证据</h3>
              <article v-for="signal in warningSignals" :key="signal.id" class="sensor-card" :data-status="signal.status">
                <div>
                  <strong>{{ signal.name }}</strong>
                  <span>阈值来源：{{ signal.thresholdSource || '未提供' }}</span>
                </div>
                <b>{{ signal.value }} {{ signal.unit }}</b>
              </article>
              <p v-if="!warningSignals.length" class="empty-state">当前快照没有可展示的传感器信号。</p>
            </section>

            <section v-else-if="activeTab === 'trace'" class="result-section">
              <h3>结论</h3>
              <div class="summary-card">
                <strong>{{ traceMethodText(bundle.trace?.method || bundle.trace?.trace?.method) }}</strong>
                <span>当前为关联与排序结果，不解释为事故发生概率。</span>
              </div>

              <AccimapWaterfall
                v-if="bundle.trace?.accimapLayers?.length"
                :layers="bundle.trace.accimapLayers"
                :compact="true"
              />

              <h3>证据</h3>
              <p v-if="bundle.trace?.retrieval?.status === 'pending'" class="section-note">相似案例正在检索。</p>
              <p v-else class="section-note">相似案例来自{{ retrievalMethodText }}。排序分不是发生概率，也不是已部署的 GNN 推理。</p>
              <div v-for="item in bundle.trace?.similarCases || []" :key="item.id" class="evidence-row">
                <span>案例 {{ item.id }}</span>
                <p>{{ item.name || item.accidentName || '相似案例' }}
                  <small>
                    排序分 {{ scoreText(item.score) }}
                    <template v-if="item.components"> · 词面 {{ scoreText(item.components.bm25) }} · 结构化 {{ scoreText(item.components.structured) }} · 语义 {{ scoreText(item.components.sbert) }}</template>
                  </small>
                </p>
              </div>
              <ul v-if="bundle.trace?.topDirectCauses?.length" class="factor-list">
                <li v-for="item in bundle.trace.topDirectCauses" :key="Array.isArray(item) ? item[0] : item.label">{{ Array.isArray(item) ? item[0] : item.label }}</li>
              </ul>
              <p v-if="!bundle.trace?.similarCases?.length && !bundle.trace?.topDirectCauses?.length" class="empty-state">详细证据请在因果图中按节点查看。</p>
            </section>

            <section v-else class="result-section">
              <h3>结论</h3>
              <article v-for="item in bundle.prediction?.predictions || []" :key="item.accidentType" class="prediction-card">
                <div><strong>{{ item.accidentType }}</strong><span>{{ item.sampleCount ?? 0 }} 条历史样本</span></div>
                <div class="share-value"><b>{{ formatShare(item.empiricalShare) }}</b><span>历史经验占比</span></div>
                <small>Wilson 区间：{{ intervalText(item.shareInterval) }}</small>
                <small v-if="item.observedOutcomes">死亡 {{ rangeText(item.observedOutcomes.deaths) }} / 受伤 {{ rangeText(item.observedOutcomes.injuries) }}</small>
                <small v-if="item.mainFactors?.directCauses?.length">直接原因：{{ factorText(item.mainFactors.directCauses) }}</small>
                <small v-if="item.mainFactors?.equipment?.length">设备：{{ factorText(item.mainFactors.equipment) }}</small>
                <small v-if="item.typicalCases?.length">代表案例：{{ item.typicalCases.map((caseItem) => caseItem.name).join('、') }}</small>
              </article>
              <p v-if="bundle.prediction?.status === 'pending'" class="empty-state">相似案例正在检索，后果分布随后补上。</p>
              <p v-else-if="!bundle.prediction?.predictions?.length" class="empty-state">样本不足，未形成后果经验分布。</p>

              <h3>证据</h3>
              <p class="section-note">经验占比来自相似历史案例，只用于后果类型比较。</p>

              <h3>设备事故发生概率</h3>
              <div class="disabled-card">
                <strong>{{ statusText(bundle.occurrenceRisk?.status) }}</strong>
                <span v-if="bundle.occurrenceRisk?.missing?.length">缺少：{{ bundle.occurrenceRisk.missing.map((item) => MISSING_TEXT[item] || item).join('、') }}</span>
                <template v-else-if="bundle.occurrenceRisk?.probability != null">
                  <span>研究估计：{{ formatShare(bundle.occurrenceRisk.probability) }}</span>
                  <span v-if="bundle.occurrenceRisk.probabilityInterval">区间：{{ intervalText(bundle.occurrenceRisk.probabilityInterval) }}</span>
                  <span>方法：泊松暴露率，尚未完成概率校准。</span>
                </template>
                <span v-else>当前数据未达到发生概率估计门槛。</span>
              </div>
            </section>

            <section class="limitations-section">
              <h3>适用限制</h3>
              <ul v-if="activeLimitations.length">
                <li v-for="item in activeLimitations" :key="item">{{ item }}</li>
              </ul>
              <p v-else>未提供额外限制；结果仍需结合现场资料与专业人员复核。</p>
            </section>
          </template>
        </div>
      </aside>
    </div>
  </Transition>
</template>

<style scoped>
.result-drawer-layer {
  position: fixed;
  inset: 0;
  z-index: var(--z-index-drawer);
  background: var(--s4j-scrim);
  backdrop-filter: blur(3px);
}
.result-drawer {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: var(--z-index-drawer);
  width: clamp(560px, 46vw, 640px);
  display: flex;
  flex-direction: column;
  background: var(--s4j-surface);
  border-left: 1px solid var(--s4j-border-strong);
  box-shadow: var(--s4j-shadow-panel);
  color: var(--s4j-text-primary);
  font-size: var(--s4j-text-md);
  line-height: 1.55;
}
.result-drawer-anim-enter-active,
.result-drawer-anim-leave-active { transition: opacity var(--s4j-duration-normal) var(--s4j-ease-expo); }
.result-drawer-anim-enter-from,
.result-drawer-anim-leave-to { opacity: 0; }
.result-drawer-anim-enter-active .result-drawer { transition: transform var(--s4j-duration-slow) var(--s4j-ease-spring); }
.result-drawer-anim-leave-active .result-drawer { transition: transform var(--s4j-duration-normal) var(--s4j-ease-expo); }
.result-drawer-anim-enter-from .result-drawer,
.result-drawer-anim-leave-to .result-drawer { transform: translateX(48px); }
.drawer-header {
  display: flex;
  max-height: 168px;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 20px 16px;
  border-bottom: 1px solid var(--s4j-border);
  box-shadow: inset 0 1px 0 var(--s4j-highlight-line);
}
.drawer-title { min-width: 0; }
.drawer-header h2, .drawer-header p { margin: 0; }
.drawer-header h2 {
  display: -webkit-box;
  margin-top: 4px;
  overflow: hidden;
  font-size: var(--s4j-text-2xl);
  font-weight: var(--s4j-font-weight-bold);
  letter-spacing: -0.015em;
  line-height: 1.35;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}
.drawer-header p { margin-top: 4px; color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); }
.eyebrow { color: var(--s4j-accent); font-family: var(--s4j-font-mono); font-size: var(--s4j-text-xs); letter-spacing: 0.08em; }
.header-actions { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; }
.header-actions button {
  min-height: 38px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-control);
  padding: 6px 11px;
  background: var(--s4j-surface-card);
  color: var(--s4j-text-primary);
  font-size: var(--s4j-text-sm);
  font-weight: var(--s4j-font-weight-medium);
  cursor: pointer;
  transition: border-color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo), color var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.header-actions button:hover:not(:disabled) { border-color: var(--s4j-border-hover); background: var(--s4j-surface-hover); }
.header-actions button.action-accent { border-color: var(--s4j-accent-border); background: var(--s4j-accent-bg); color: var(--s4j-accent-soft); }
.header-actions button.action-accent:hover:not(:disabled) { border-color: var(--s4j-accent); }
.header-actions button.action-primary { border-color: transparent; background: var(--s4j-accent); color: var(--s4j-accent-contrast); }
.header-actions button.action-primary:hover:not(:disabled) { background: var(--s4j-accent-hover); }
.header-actions button:disabled { opacity: 0.48; cursor: not-allowed; }
.header-actions button:focus-visible, .result-tabs button:focus-visible { outline: none; box-shadow: var(--s4j-focus-ring); }
.header-actions .close-button { min-width: 38px; padding: 0; font-size: var(--s4j-text-2xl); line-height: 1; background: transparent; border-color: transparent; color: var(--s4j-text-secondary); }
.header-actions .close-button:hover { background: var(--s4j-surface-hover); color: var(--s4j-text-primary); }
.source-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  padding: 10px 20px;
  color: var(--s4j-text-secondary);
  font-size: var(--s4j-text-sm);
  background: var(--s4j-surface-muted);
  border-bottom: 1px solid var(--s4j-border);
}
.source-strip span { min-width: 0; overflow-wrap: anywhere; }
.source-strip b { display: block; margin-bottom: 2px; color: var(--s4j-text-muted); font-size: var(--s4j-text-xs); font-weight: var(--s4j-font-weight-medium); }
.verification.qualified { color: var(--s4j-accent-soft); }
.verification.research, .verification.partial, .verification.disabled, .verification.data-insufficient, .verification.fallback { color: var(--risk-medium); }
.verification.failed { color: var(--risk-high); }
.result-tabs { display: grid; grid-template-columns: repeat(4, 1fr); border-bottom: 1px solid var(--s4j-border); background: var(--s4j-surface); }
.result-tabs button {
  min-height: 44px;
  padding: 10px 4px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--s4j-text-secondary);
  font-size: var(--s4j-text-base);
  font-weight: var(--s4j-font-weight-medium);
  cursor: pointer;
  transition: color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo), border-color var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.result-tabs button:hover:not(.active) { color: var(--s4j-text-primary); background: var(--s4j-surface-hover); }
.result-tabs button.active { border-color: var(--s4j-accent); background: var(--s4j-accent-bg); color: var(--s4j-text-primary); font-weight: var(--s4j-font-weight-bold); }
.evidence-chain { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 10px; padding: 0; list-style: none; }
.evidence-chain li {
  padding: 4px 10px;
  border: 1px solid var(--s4j-border);
  border-radius: 999px;
  background: var(--s4j-surface-muted);
  color: var(--s4j-text-soft);
  font-size: var(--s4j-text-xs);
}
.chain-note { margin: 0 0 12px; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); line-height: 1.55; }
.drawer-body { flex: 1; min-height: 0; overflow: auto; padding: 16px 20px 28px; }
.drawer-loading { display: grid; min-height: 260px; align-content: center; gap: 14px; color: var(--s4j-text-secondary); }
.result-section h3, .limitations-section h3 { margin: 20px 0 10px; color: var(--s4j-text-soft); font-size: var(--s4j-text-sm); font-weight: var(--s4j-font-weight-bold); letter-spacing: 0.04em; text-transform: uppercase; }
.result-section > h3:first-child { margin-top: 0; }
.metric-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.metric-grid.two-columns { grid-template-columns: repeat(2, 1fr); }
.metric-grid > div, .summary-card, .simulation-banner, .disabled-card {
  padding: 14px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-card);
  background: var(--s4j-surface-card);
  box-shadow: var(--s4j-shadow-card), inset 0 1px 0 var(--s4j-highlight-line);
}
.metric-grid strong, .metric-grid span, .summary-card strong, .summary-card span, .simulation-banner strong, .simulation-banner span, .simulation-banner small, .disabled-card strong, .disabled-card span { display: block; }
.metric-grid strong { font-family: var(--s4j-font-mono); font-size: var(--s4j-text-2xl); font-variant-numeric: tabular-nums; }
.metric-grid span, .summary-card span, .simulation-banner span, .simulation-banner small, .disabled-card span { margin-top: 4px; color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); }
.simulation-banner strong { color: var(--s4j-accent-soft); }
.disabled-card strong { color: var(--risk-medium); }
.factor-list { display: flex; flex-wrap: wrap; gap: 7px; margin: 12px 0 0; padding: 0; list-style: none; }
.factor-list li {
  padding: 6px 11px;
  border: 1px solid var(--s4j-accent-border);
  border-radius: 999px;
  background: var(--s4j-accent-bg);
  color: var(--s4j-accent-soft);
  font-size: var(--s4j-text-sm);
}
.evidence-row, .sensor-card, .prediction-card {
  display: flex;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 14px;
  margin-bottom: 8px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-card);
  background: var(--s4j-surface-card);
}
.evidence-row > span { flex: 0 0 100px; color: var(--s4j-accent-soft); font-size: var(--s4j-text-sm); font-weight: var(--s4j-font-weight-medium); }
.evidence-row p { flex: 1; margin: 0; color: var(--s4j-text-primary); font-size: var(--s4j-text-base); line-height: 1.55; }
.evidence-row small, .prediction-card small { display: block; margin-top: 4px; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); overflow-wrap: anywhere; }
.sensor-card strong, .sensor-card span, .prediction-card strong, .prediction-card span { display: block; }
.sensor-card span, .prediction-card span { margin-top: 4px; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.sensor-card b { font-family: var(--s4j-font-mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
.sensor-card[data-status='alert'] b, .sensor-card[data-status='warning'] b { color: var(--risk-high); }
.prediction-card { flex-wrap: wrap; }
.prediction-card > .share-value { text-align: right; }
.prediction-card > .share-value b { color: var(--s4j-accent); font-family: var(--s4j-font-mono); font-size: var(--s4j-text-2xl); }
.prediction-card > small { flex: 0 0 100%; }
.section-note, .empty-state { margin: 0 0 10px; color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); }
.limitations-section { margin-top: 20px; padding-top: 4px; border-top: 1px solid var(--s4j-border); }
.limitations-section ul { margin: 0; padding-left: 20px; }
.limitations-section li, .limitations-section p { margin: 6px 0; color: var(--s4j-text-soft); font-size: var(--s4j-text-sm); line-height: 1.6; }
/* v1.2（C2）：CCPS 主评 + 矩阵定位双卡片样式 */
.risk-dual-card { display: grid; grid-template-columns: minmax(220px, 1fr) minmax(280px, 1.4fr); gap: 12px; margin: 14px 0 4px; }
.risk-card--ccps { border-left: 4px solid var(--ccps-color, var(--s4j-accent)); }
.risk-card > header { padding: 11px 13px; border-bottom: 1px solid var(--s4j-border); }
.risk-card__eyebrow { display: block; color: var(--s4j-accent-soft); font-size: var(--s4j-text-xs); letter-spacing: .04em; }
.risk-card h4 { margin: 4px 0 0; color: var(--ccps-color, var(--s4j-text-primary)); font-size: var(--s4j-text-lg); font-weight: 700; }
.risk-card__body { display: flex; flex-direction: column; gap: 10px; }
.risk-card__score { display: flex; align-items: baseline; gap: 8px; }
.risk-card__score strong { font-family: var(--s4j-font-mono); font-size: var(--s4j-text-3xl); color: var(--ccps-color, var(--s4j-text-primary)); }
.risk-card__score span { color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.risk-card__breakdown { margin: 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.risk-card__breakdown div { display: flex; flex-direction: column; gap: 2px; padding: 7px 8px; border-radius: var(--s4j-radius-control); background: var(--s4j-surface-muted); }
.risk-card__breakdown dt { color: var(--s4j-text-secondary); font-size: var(--s4j-text-xs); }
.risk-card__breakdown dd { margin: 0; color: var(--s4j-text-primary); font-family: var(--s4j-font-mono); font-size: var(--s4j-text-base); font-weight: 600; }
.risk-card > footer { padding: 8px 13px; border-top: 1px solid var(--s4j-border); background: var(--s4j-surface-muted); }
.risk-card > footer small { color: var(--s4j-text-secondary); font-size: var(--s4j-text-xs); line-height: 1.5; }
.matrix-grid { display: grid; grid-template-columns: minmax(48px, auto) repeat(5, minmax(46px, 1fr)); gap: 3px; overflow-x: auto; font-size: var(--s4j-text-xs); }
.matrix-cell { padding: 5px 2px; border-radius: 4px; background: var(--s4j-surface-overlay); color: var(--s4j-text-secondary); text-align: center; line-height: 1.2; min-height: 28px; display: flex; align-items: center; justify-content: center; white-space: nowrap; }
.matrix-corner { font-size: var(--s4j-text-xs); color: var(--s4j-text-muted); background: transparent; }
.matrix-col-header, .matrix-row-header { color: var(--s4j-text-secondary); font-weight: 600; font-size: var(--s4j-text-xs); background: var(--s4j-surface-muted); white-space: nowrap; }
.matrix-cell--active { background: var(--ccps-color, var(--s4j-accent)); color: var(--s4j-white); font-weight: 700; box-shadow: 0 0 0 2px var(--s4j-border-hover); }
@media (max-width: 1080px) {
  .result-drawer { width: min(100%, 640px); }
  .source-strip { grid-template-columns: 1fr; }
  .result-tabs button { font-size: var(--s4j-text-base); }
  .risk-dual-card { grid-template-columns: 1fr; }
}
</style>
