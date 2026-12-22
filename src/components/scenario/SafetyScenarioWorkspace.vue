<template>
  <main class="safety-scenario-workspace">
    <header class="safety-scenario-workspace__header">
      <div>
        <span class="safety-scenario-workspace__eyebrow">案例证据 · 仿真遥测 · 屏障状态</span>
        <h2 class="safety-scenario-workspace__title">安全场景研判</h2>
        <p>按任务完成事故溯源、预警演练与屏障评估，所有结论同时展示证据和适用限制。</p>
      </div>
      <div class="scenario-source-badges" aria-label="安全场景数据状态">
        <span>案例库驱动</span>
        <span>仿真传感器</span>
        <span>真实接口预留</span>
      </div>
    </header>

    <nav class="scenario-mode-switcher" aria-label="安全场景分析模式">
      <button
        v-for="mode in modes"
        :key="mode.key"
        data-testid="scenario-mode"
        :class="['scenario-mode', { active: store.activeMode === mode.key }]"
        type="button"
        :aria-pressed="store.activeMode === mode.key"
        @click="store.setMode(mode.key)"
      >
        <strong>{{ mode.label }}</strong>
        <span>{{ mode.description }}</span>
      </button>
    </nav>

    <p v-if="store.error" class="scenario-error" role="alert">{{ store.error }}</p>

    <section class="scenario-cockpit" :aria-label="`${activeModeMeta.label}工作区`">
      <aside class="scenario-cockpit__task-panel">
        <header class="scenario-panel-heading">
          <span>当前任务</span>
          <h2>{{ activeModeMeta.label }}</h2>
          <p>{{ activeModeMeta.instruction }}</p>
        </header>

        <template v-if="store.activeMode === 'trace'">
          <ScenarioTypeSelector
            :model-value="store.traceDraft.observedAccidentTypes"
            :types="store.catalog.supportedAccidentTypes"
            @update:model-value="store.setTraceTypes"
          />
          <TraceQuestionCard
            v-if="store.traceResult?.question"
            :question="store.traceResult.question"
            @answer="answerTraceQuestion(store.traceResult.question, $event)"
          />
          <TraceEvidenceForm
            :selected-types="store.traceDraft.observedAccidentTypes"
            :loading="store.loading.trace"
            @evaluate="store.evaluateTrace"
          />
        </template>

        <template v-else-if="store.activeMode === 'warning'">
          <label class="scenario-field">
            <span>演练场景</span>
            <select v-model="selectedScenarioId" :disabled="warningRunning">
              <option v-if="store.catalog.scenarios.length === 0" value="">暂无可用场景</option>
              <option v-for="item in store.catalog.scenarios" :key="item.id" :value="item.id">{{ item.name || item.label || item.id }}</option>
            </select>
          </label>
          <article v-if="selectedScenario" class="scenario-context-card">
            <strong>{{ selectedScenario.name || selectedScenario.label || selectedScenario.id }}</strong>
            <p>{{ selectedScenario.description || '使用固定时间线和可复现传感器关键帧进行演练。' }}</p>
            <dl>
              <div><dt>设备</dt><dd>{{ selectedScenario.context?.equipment || '未指定' }}</dd></div>
              <div><dt>操作</dt><dd>{{ selectedScenario.context?.operation || '未指定' }}</dd></div>
            </dl>
          </article>
          <div class="scenario-primary-actions">
            <button class="primary" type="button" :disabled="!selectedScenario || warningRunning" @click="startWarning">
              {{ warningRunning ? '演练进行中' : '启动预警演练' }}
            </button>
            <button type="button" :disabled="!selectedScenario" @click="resetWarning">重置演练</button>
          </div>
          <p class="simulation-notice">当前为可复现仿真数据。OPC UA、Modbus、MQTT 适配器仅在配置现场端点后连接，未配置时保持断开。</p>
        </template>

        <template v-else>
          <label class="scenario-field">
            <span>潜在事故类型</span>
            <select :value="store.barrierDraft.potentialAccidentType" @change="setBarrierPotentialType($event.target.value)">
              <option value="">请选择事故类型</option>
              <option v-for="type in barrierAccidentTypes" :key="type.id" :value="type.id">{{ type.label }}</option>
            </select>
          </label>
          <BarrierAssessmentForm
            :barriers="store.catalog.barriers"
            :model-value="store.barrierDraft.barrierStates"
            :disabled="!store.barrierDraft.potentialAccidentType"
            @update:model-value="updateBarrierStates"
            @evaluate="store.evaluateBarrier"
          />
        </template>
      </aside>

      <section class="scenario-cockpit__result-panel" aria-live="polite">
        <header class="scenario-result-heading">
          <div><span>分析输出</span><h2>{{ activeModeMeta.resultTitle }}</h2></div>
          <span class="scenario-result-status">{{ resultStatusText }}</span>
        </header>

        <template v-if="store.activeMode === 'trace'">
          <CandidateChainList v-if="traceCandidates.length" :candidates="traceCandidates" @open-accident="emit('open-accident', $event)" />
          <S4jEmptyState v-else data-testid="scenario-empty-state" title="等待事故溯源" description="选择事故类型并开始溯源后，此处将显示候选链、六层 AcciMap 证据、支持案例和适用限制。" />
        </template>

        <template v-else-if="store.activeMode === 'warning'">
          <WarningScenarioRunner
            v-if="selectedScenario"
            :scenario="selectedScenario"
            :running="warningRunning"
            @snapshot="handleWarningSnapshot"
            @reset="resetWarning"
            @finished="warningRunning = false"
          />
          <WarningAssessmentResult v-if="store.warningResult" :result="store.warningResult" />
          <S4jEmptyState v-else data-testid="scenario-empty-state" title="等待仿真演练" description="选择场景并启动后，此处将显示演练进度、传感器状态、预警结论、证据和限制。" />
        </template>

        <template v-else>
          <BarrierAssessmentResult v-if="store.barrierResult" :result="store.barrierResult" />
          <S4jEmptyState v-else data-testid="scenario-empty-state" title="等待屏障评估" description="选择潜在事故类型并设置屏障状态后，此处将显示健康度、薄弱屏障、防护缺口和数据完整度。" />
        </template>
      </section>
    </section>

    <footer class="safety-scenario-workspace__reports">
      <div><strong>分析报告</strong><span>{{ store.hasReportContent ? '当前结果可导出为内部分析快照。' : '完成任一分析后可导出。' }}</span></div>
      <div class="scenario-report-actions"><ScenarioReportExport :disabled="!store.hasReportContent" /><ScenarioReportPrintView :disabled="!store.hasReportContent" /></div>
    </footer>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useScenarioAnalysisStore } from '@/stores/scenarioAnalysis.js'
import { notifyCaught } from '@/services/notify.js'
import S4jEmptyState from '@/components/ui/S4jEmptyState.vue'
import BarrierAssessmentForm from './BarrierAssessmentForm.vue'
import BarrierAssessmentResult from './BarrierAssessmentResult.vue'
import CandidateChainList from './CandidateChainList.vue'
import ScenarioReportExport from './ScenarioReportExport.vue'
import ScenarioReportPrintView from './ScenarioReportPrintView.vue'
import ScenarioTypeSelector from './ScenarioTypeSelector.vue'
import TraceEvidenceForm from './TraceEvidenceForm.vue'
import TraceQuestionCard from './TraceQuestionCard.vue'
import WarningScenarioRunner from './WarningScenarioRunner.vue'
import WarningAssessmentResult from './WarningAssessmentResult.vue'

const emit = defineEmits(['open-accident'])
const store = useScenarioAnalysisStore()
const modes = Object.freeze([
  { key: 'trace', label: '事故溯源', description: '从案例证据构建六层致因链' },
  { key: 'warning', label: '预警演练', description: '使用可复现仿真传感器时间线' },
  { key: 'barrier', label: '屏障评估', description: '检查独立防护屏障的健康状态' }
])
const modeMetadata = Object.freeze({
  trace: { label: '事故溯源', instruction: '选择已观察到的事故类型，按服务端问题补充证据，再启动分析。', resultTitle: '候选致因链与案例证据' },
  warning: { label: '预警演练', instruction: '选择仿真场景，确认设备与操作背景，再启动确定性时间线。', resultTitle: '仿真传感器与预警结论' },
  barrier: { label: '屏障评估', instruction: '选择潜在事故类型，为每项屏障设置当前状态，再更新评估。', resultTitle: '屏障健康度与防护缺口' }
})
const selectedScenarioId = ref(store.catalog.scenarios[0]?.id || '')
const warningRunning = ref(false)
const selectedScenario = computed(() => store.catalog.scenarios.find((item) => item.id === selectedScenarioId.value) || null)
const activeModeMeta = computed(() => modeMetadata[store.activeMode] || modeMetadata.trace)
const traceCandidates = computed(() => store.traceResult?.candidateChains || store.traceResult?.chains || [])
const barrierAccidentTypes = computed(() => store.catalog.supportedAccidentTypes.map((type) => ({
  id: type.id || type.value || type.label || type.name,
  label: type.label || type.name || type.id || type.value
})).filter((type) => type.id))
const resultStatusText = computed(() => {
  if (store.loading[store.activeMode]) return '正在计算'
  const result = store.activeMode === 'trace' ? store.traceResult : store.activeMode === 'warning' ? store.warningResult : store.barrierResult
  if (!result) return '等待输入'
  return result.status === 'data-insufficient' || result.status === 'case_coverage_insufficient' ? '数据不足' : '已有结果'
})

onMounted(() => {
  store.loadCatalog().then(() => {
    if (!selectedScenarioId.value) selectedScenarioId.value = store.catalog.scenarios[0]?.id || ''
  }).catch((error) => notifyCaught(error, '安全场景目录加载失败'))
})

watch(selectedScenarioId, () => { warningRunning.value = false })

function answerTraceQuestion(question, answer) {
  if (!question?.id) return
  store.answerTraceQuestion(question.id, answer)
  store.evaluateTrace().catch((error) => notifyCaught(error, '事故溯源评估失败'))
}

function startWarning() {
  if (!selectedScenario.value) return
  warningRunning.value = true
}

function handleWarningSnapshot(snapshot) {
  if (!warningRunning.value || !selectedScenario.value) return
  const { id: scenarioId, context = {} } = selectedScenario.value
  store.setWarningSnapshot({
    scenarioId,
    context: {
      equipment: context.equipment || '',
      operation: context.operation || '',
      potentialAccidentTypes: [...(context.potentialAccidentTypes || [])]
    },
    elapsedMs: snapshot.elapsedMs,
    sensorSnapshot: snapshot.sensors
  })
  store.warningDraft.scenarioId = scenarioId
  store.warningDraft.context = {
    equipment: context.equipment || '',
    operation: context.operation || '',
    potentialAccidentTypes: [...(context.potentialAccidentTypes || [])]
  }
  store.evaluateWarning().catch((error) => notifyCaught(error, '预警评估失败', { dedupeMs: 8000, key: 'scenario-warning' }))
}

function resetWarning() {
  const scenarioId = selectedScenarioId.value
  warningRunning.value = false
  store.resetWarning()
  selectedScenarioId.value = scenarioId
}

function setBarrierPotentialType(type) {
  store.barrierDraft.potentialAccidentType = type
}

function updateBarrierStates(states) {
  const previous = store.barrierDraft.barrierStates
  Object.entries(states || {}).forEach(([barrierId, state]) => {
    if (previous[barrierId] !== state) store.setBarrierState(barrierId, state)
  })
}
</script>

<style scoped>
.safety-scenario-workspace { min-height: 100%; box-sizing: border-box; padding: 16px; overflow: auto; color: var(--s4j-text-primary); background: transparent; }
.safety-scenario-workspace__header { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; margin-bottom: 12px; }
.safety-scenario-workspace__eyebrow, .scenario-panel-heading > span, .scenario-result-heading > div > span { color: var(--s4j-accent); font-family: var(--s4j-font-mono); font-size: var(--s4j-text-sm); letter-spacing: .04em; }
.safety-scenario-workspace__title { margin: 2px 0 4px; font-size: var(--s4j-text-lg); line-height: 1.3; font-weight: 700; }
.safety-scenario-workspace__header p { max-width: 720px; margin: 0; color: var(--s4j-text-secondary); font-size: var(--s4j-text-md); line-height: 1.6; }
.scenario-source-badges { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 7px; max-width: 360px; }
.scenario-source-badges span { padding: 6px 11px; border: 1px solid var(--s4j-border); border-radius: 999px; background: var(--s4j-surface-card); color: var(--s4j-text-soft); font-size: var(--s4j-text-sm); }
.scenario-mode-switcher { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 12px; }
.scenario-mode {
  min-height: 64px;
  display: grid;
  gap: 3px;
  padding: 8px 14px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-panel);
  background: var(--s4j-surface-card);
  box-shadow: var(--s4j-shadow-card), inset 0 1px 0 var(--s4j-highlight-line);
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo), transform var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.scenario-mode strong { font-size: var(--s4j-text-md); }
.scenario-mode span { color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); line-height: 1.4; }
.scenario-mode:hover, .scenario-mode:focus-visible { border-color: var(--s4j-accent-border); outline: none; background: var(--s4j-accent-bg); transform: translateY(-1px); }
.scenario-mode.active { border-color: var(--s4j-accent); background: linear-gradient(90deg, var(--s4j-accent-bg), transparent 72%), var(--s4j-surface-card); box-shadow: inset 3px 0 0 var(--s4j-accent), var(--s4j-shadow-card); }
.scenario-mode.active span { color: var(--s4j-accent-soft); }
.scenario-error { margin: 0 0 14px; padding: 10px 13px; border: 1px solid color-mix(in srgb, var(--risk-extreme) 38%, transparent); border-radius: var(--s4j-radius-control); background: color-mix(in srgb, var(--s4j-danger) 17%, transparent); color: var(--risk-high); font-size: var(--s4j-text-md); line-height: 1.55; }
.scenario-cockpit { min-height: 390px; display: grid; grid-template-columns: minmax(340px, 390px) minmax(0, 1fr); gap: 16px; align-items: stretch; }
.scenario-cockpit__task-panel, .scenario-cockpit__result-panel {
  min-width: 0;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-panel);
  background: var(--s4j-surface-card);
  box-shadow: var(--s4j-shadow-card), inset 0 1px 0 var(--s4j-highlight-line);
}
.scenario-cockpit__task-panel { padding: 14px; }
.scenario-cockpit__result-panel { min-height: 390px; overflow: auto; }
.scenario-panel-heading, .scenario-result-heading { padding-bottom: 10px; border-bottom: 1px solid var(--s4j-border); }
.scenario-panel-heading h2, .scenario-result-heading h2 { margin: 3px 0 0; font-size: var(--s4j-text-lg); line-height: 1.35; }
.scenario-panel-heading p { margin: 5px 0 0; color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); line-height: 1.5; }
.scenario-result-heading { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 14px 16px; background: var(--s4j-surface-header); backdrop-filter: blur(10px); }
.scenario-result-status { flex: 0 0 auto; padding: 5px 10px; border: 1px solid var(--s4j-accent-border); border-radius: 999px; background: var(--s4j-accent-bg); color: var(--s4j-accent-soft); font-size: var(--s4j-text-sm); font-weight: var(--s4j-font-weight-medium); }
.scenario-field { display: grid; gap: 7px; margin-top: 15px; }
.scenario-field > span { color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); }
.scenario-field select { min-height: 42px; padding: 0 11px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-muted); color: inherit; font-size: var(--s4j-text-md); }
.scenario-context-card { margin-top: 12px; padding: 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-muted); }
.scenario-context-card strong { font-size: var(--s4j-text-md); }
.scenario-context-card p { margin: 6px 0 10px; color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); line-height: 1.55; }
.scenario-context-card dl { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 0; }
.scenario-context-card dl div { padding: 8px; border-radius: var(--s4j-radius-control); background: var(--s4j-surface-card); border: 1px solid var(--s4j-border); }
.scenario-context-card dt { color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.scenario-context-card dd { margin: 3px 0 0; font-size: var(--s4j-text-base); }
.scenario-primary-actions { display: grid; grid-template-columns: 1fr auto; gap: 8px; margin-top: 13px; }
.scenario-primary-actions button { min-height: 44px; padding: 0 14px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-muted); color: inherit; font-size: var(--s4j-text-md); cursor: pointer; transition: border-color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo); }
.scenario-primary-actions button:hover:not(:disabled) { border-color: var(--s4j-border-hover); background: var(--s4j-surface-hover); }
.scenario-primary-actions button.primary { border-color: transparent; background: var(--s4j-accent); color: var(--s4j-accent-contrast); font-weight: 700; }
.scenario-primary-actions button.primary:hover:not(:disabled) { background: var(--s4j-accent-hover); }
.scenario-primary-actions button:disabled { opacity: .42; cursor: not-allowed; }
.simulation-notice { margin: 12px 0 0; padding: 10px 12px; border-left: 3px solid var(--s4j-info); border-radius: 0 var(--s4j-radius-control) var(--s4j-radius-control) 0; background: color-mix(in srgb, var(--s4j-info) 11%, transparent); color: var(--s4j-text-soft); font-size: var(--s4j-text-base); line-height: 1.55; }
.scenario-empty-state { min-height: 290px; display: grid; place-content: center; gap: 8px; padding: 24px; text-align: center; }
.scenario-empty-state strong { font-size: var(--s4j-text-lg); }
.scenario-empty-state p { max-width: 560px; margin: 0; color: var(--s4j-text-secondary); font-size: var(--s4j-text-md); line-height: 1.7; }
.safety-scenario-workspace__reports { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-top: 14px; padding: 14px 16px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); background: var(--s4j-surface-card); box-shadow: var(--s4j-shadow-card); }
.safety-scenario-workspace__reports > div:first-child { display: grid; gap: 3px; }
.safety-scenario-workspace__reports strong { font-size: var(--s4j-text-md); }
.safety-scenario-workspace__reports span { color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); }
.scenario-report-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
@media (max-width: 1080px) { .scenario-cockpit { grid-template-columns: 1fr; }.scenario-cockpit__result-panel { min-height: 360px; }.safety-scenario-workspace__header { flex-direction: column; }.scenario-source-badges { justify-content: flex-start; max-width: none; } }
@media (max-width: 720px) { .safety-scenario-workspace { padding: 14px; }.scenario-mode-switcher { grid-template-columns: 1fr; }.safety-scenario-workspace__reports { align-items: stretch; flex-direction: column; }.scenario-report-actions { justify-content: flex-start; } }
@media (prefers-reduced-motion: reduce) { *,*::before,*::after { transition: none!important; animation: none!important; scroll-behavior: auto!important; } }
</style>
