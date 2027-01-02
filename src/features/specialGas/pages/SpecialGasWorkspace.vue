<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import SpecialGasBoundaryNotice from '../components/SpecialGasBoundaryNotice.vue'
import SpecialGasStepBar from '../components/SpecialGasStepBar.vue'
import SpecialGasScenarioForm from '../components/SpecialGasScenarioForm.vue'
import SpecialGasTelemetryPanel from '../components/SpecialGasTelemetryPanel.vue'
import SpecialGasResultSummary from '../components/SpecialGasResultSummary.vue'
import ConcentrationChart from '../components/ConcentrationChart.vue'
import InterlockTimeline from '../components/InterlockTimeline.vue'
import SpecialGasAssessmentTabs from '../components/SpecialGasAssessmentTabs.vue'
import SpecialGasCausalGraph from '../components/SpecialGasCausalGraph.vue'
import SpecialGasEvidenceDrawer from '../components/SpecialGasEvidenceDrawer.vue'
import SpecialGasPromoteModal from '../components/SpecialGasPromoteModal.vue'
import SpecialGasReportPreview from '../components/SpecialGasReportPreview.vue'
import SpecialGasConsequencePanel from '../components/SpecialGasConsequencePanel.vue'
import InterlockTradeoffSimulator from '../components/InterlockTradeoffSimulator.vue'
import ContextCopilotDrawer from '../components/ContextCopilotDrawer.vue'
import S4jLoading from '@/components/ui/S4jLoading.vue'
import { notifyCaught, notifySuccess } from '@/services/notify.js'
import { useAccount } from '@/stores/account.js'
import { useSpecialGasWorkspaceStore, mergeTradeoff } from '../stores/specialGasWorkspace.js'
import { exportKnowledgePack, importKnowledgePack, promoteMeasure, promoteRiskPoint, runTradeoff, runUncertainty } from '../services/specialGasApi.js'
import { buildSpecialGasHash, parseSpecialGasHash } from '../services/specialGasHash.js'

const store = useSpecialGasWorkspaceStore()
const account = useAccount()
const evidenceOpen = ref(false)
const copilotOpen = ref(false)
const selectedEvidence = ref('')
const promoteOpen = ref(false)
const promoteTarget = ref({ findingKind: '', findingRef: '', title: '' })
const canWrite = computed(() => account.hasPermission('data.edit') || account.hasPermission('data.import'))
const canManage = computed(() => account.hasPermission('system.manage'))
const defaultSimulationSignals = [
  { recordedAt: '2026-07-14T00:00:00.000Z', status: 'normal', signals: { cabinetPpm: 0.4, roomPpm: 0, exhaustFlowM3h: 720 } },
  { recordedAt: '2026-07-14T00:00:10.000Z', status: 'warning', signals: { cabinetPpm: 18.5, roomPpm: 1.2, exhaustFlowM3h: 715 } }
]
const simulationSnapshot = { provider: 'simulation', sourceType: 'simulation', quality: 'synthetic', scenarioId: 'connection-leak', seed: 20260714, generatedAt: '2026-07-14T00:00:00.000Z', signals: defaultSimulationSignals }
const defaultDraft = { materialId: 'hydrogen-v1', equipmentTemplateId: 'gas-cabinet-v1', leak: { diameter: { value: 2, unit: 'mm' }, upstreamPressure: { value: 0.8, unit: 'MPa' }, downstreamPressure: { value: 101325, unit: 'Pa' }, temperature: { value: 25, unit: 'C' }, dischargeCoefficient: 0.72 }, environment: { cabinetVolume: { value: 1.2, unit: 'm3' }, roomVolume: { value: 80, unit: 'm3' }, exhaustFlow: { value: 720, unit: 'm3/h' } }, telemetry: simulationSnapshot, barriers: { detectorDelaySeconds: 2, shutdownDelaySeconds: 3, tailGasRemovalEfficiency: 0.8 }, lopa: { initiatingFrequencyPerYear: 0.1, modifiers: [1], ipls: [{ id: 'detector-v1', pfd: 0.1, independentGroup: 'gds' }, { id: 'shutdown-v1', pfd: 0.1, independentGroup: 'esd' }, { id: 'exhaust-v1', pfd: 0.1, independentGroup: 'lev' }] } }
function seriesFromRun(run) {
  const result = run?.result?.concentration || {}
  return (result.timeSeconds || []).map((time, index) => ({ timeSeconds: time, cabinetPpm: result.cabinetPpm?.[index] || 0, roomPpm: result.roomPpm?.[index] || 0 }))
}
const series = computed(() => seriesFromRun(store.baselineRun || store.run))
const compareSeries = computed(() => store.compareRun ? seriesFromRun(store.compareRun) : [])
const diameterError = computed(() => {
  const value = Number(store.draft?.leak?.diameter?.value)
  return Number.isFinite(value) && value <= 0 ? '泄漏孔径必须大于 0' : ''
})
const telemetrySnapshot = computed(() => store.telemetryReplay || simulationSnapshot)
const reportReady = computed(() => Boolean(store.reportRunId))
const reportSections = ref(null)
const uncertainty = ref(null)
const uncertaintyStatus = ref('idle')
const uncertaintyError = ref('')
let uncertaintyRequestId = 0
const resultStep = computed(() => ['consequence', 'barriers', 'report'].includes(store.step))
watch(() => store.run?.id, () => {
  uncertaintyRequestId += 1
  const persisted = store.run?.result?.uncertainty || null
  uncertainty.value = persisted
  uncertaintyStatus.value = persisted ? 'complete' : 'idle'
  uncertaintyError.value = ''
}, { immediate: true })
const summaryCollapsed = ref(false)
const activeDraft = computed(() => store.draft || defaultDraft)
const materialLabel = computed(() => store.catalog.materials.find((item) => item.id === activeDraft.value.materialId)?.name || activeDraft.value.materialId || '未选择')
function quantityText(quantity) {
  if (quantity?.value == null || quantity.value === '') return '未填写'
  return `${quantity.value} ${quantity.unit || ''}`.trim()
}
function syncHash() {
  if (typeof window === 'undefined') return
  const next = buildSpecialGasHash({ step: store.step, runId: store.run?.id || '' })
  if (window.location.hash !== next) window.location.hash = next
}
async function restoreFromHash() {
  const parsed = typeof window !== 'undefined' ? parseSpecialGasHash(window.location.hash) : null
  if (!parsed) return
  if (parsed.step) store.step = parsed.step
  if (parsed.runId) {
    if (parsed.runId !== store.run?.id || !store.draft?.materialId) {
      await store.loadExistingRun(parsed.runId).catch((error) => notifyCaught(error, '特气运行加载失败'))
    }
    await store.openEvidence(parsed.runId).catch(() => {})
  }
  if (!store.draft) store.setDraft(defaultDraft)
  syncHash()
}
onMounted(() => {
  const parsed = typeof window !== 'undefined' ? parseSpecialGasHash(window.location.hash) : null
  if (!parsed?.runId) store.setDraft(defaultDraft)
  restoreFromHash()
  store.loadCatalog().catch((error) => notifyCaught(error, '特气目录加载失败'))
  if (typeof window !== 'undefined') window.addEventListener('hashchange', restoreFromHash)
})
onUnmounted(() => {
  if (typeof window !== 'undefined') window.removeEventListener('hashchange', restoreFromHash)
})
async function saveScenario() {
  if (diameterError.value) {
    notifyCaught(new Error(diameterError.value), diameterError.value)
    return
  }
  try {
    const scenario = await store.saveScenario()
    if (!scenario?.id) return
    const finalRun = await store.runAnalysis(scenario.id)
    if (finalRun && finalRun.status !== 'failed') {
      store.step = 'consequence'
      syncHash()
      await store.openEvidence(finalRun.id).catch(() => {})
    }
  } catch (error) {
    notifyCaught(error, store.error || '特气场景分析失败')
  }
}
async function openEvidence(reference) {
  selectedEvidence.value = reference || ''
  evidenceOpen.value = true
  await store.openEvidence().catch(() => {})
}
function loadSimulationTelemetry() {
  const nextSnapshot = {
    ...simulationSnapshot,
    generatedAt: new Date().toISOString(),
    signals: defaultSimulationSignals.map((item) => ({ ...item, signals: { ...item.signals } }))
  }
  store.telemetryReplay = nextSnapshot
  store.telemetryStatus = 'idle'
  store.telemetryError = ''
  if (store.draft) {
    store.setDraft({ ...store.draft, telemetry: nextSnapshot })
  }
  notifySuccess('已载入仿真遥测样本')
}
async function loadFileReplayTelemetry(payload) {
  const filename = payload?.filename || '本地回放文件'
  const samples = Array.isArray(payload?.samples) ? payload.samples : []
  const nextSnapshot = {
    provider: filename,
    sourceType: 'file-replay',
    quality: 'unverified',
    scenarioId: filename,
    seed: null,
    generatedAt: new Date().toISOString(),
    signals: samples,
    samples
  }
  store.telemetryReplay = nextSnapshot
  if (store.draft) {
    store.setDraft({ ...store.draft, telemetry: nextSnapshot })
  }
  await validateReplay(samples, nextSnapshot)
}
async function validateReplay(overrideSamples, baseSnapshot = telemetrySnapshot.value) {
  const samples = Array.isArray(overrideSamples)
    ? overrideSamples
    : (baseSnapshot?.samples || baseSnapshot?.signals || [])
  try {
    const validated = await store.validateTelemetryReplay(samples)
    if (validated) {
      store.telemetryReplay = {
        ...baseSnapshot,
        ...validated,
        quality: validated.provenanceStatus || baseSnapshot?.quality || 'unverified',
        signals: validated.samples || samples,
        samples: validated.samples || samples
      }
    }
    notifySuccess('遥测回放校验完成')
  } catch (error) {
    notifyCaught(error, '遥测回放校验失败')
  }
}
function openPromote(target) {
  promoteTarget.value = target
  promoteOpen.value = true
}
async function submitPromote(kind, payload) {
  if (!store.run?.id) return
  try {
    if (kind === 'risk') await promoteRiskPoint(store.run.id, payload)
    else await promoteMeasure(store.run.id, payload)
    notifySuccess(kind === 'risk' ? '已转入风险点' : '已转入整改项')
    promoteOpen.value = false
  } catch (error) {
    notifyCaught(error, '转入台账失败')
  }
}
async function rerunCompare() {
  try {
    const scenario = await store.saveScenario()
    if (!scenario?.id) return
    const finalRun = await store.runAnalysis(scenario.id)
    if (finalRun?.id) {
      syncHash()
      await store.openEvidence(finalRun.id).catch(() => {})
    }
  } catch (error) {
    notifyCaught(error, '对照工况重算失败')
  }
}
async function exportReport() {
  try {
    const blob = await store.downloadReport(undefined, 'docx', reportSections.value)
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && blob) {
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `S4J_半导体特气安全分析_${store.reportRunId || store.run?.id}.docx`
      link.click()
      URL.revokeObjectURL(url)
    }
    notifySuccess('报告已导出')
  } catch (error) {
    notifyCaught(error, store.reportError || '报告导出失败')
  }
}
async function exportPdfReport() {
  try {
    const blob = await store.downloadPdfReport(undefined, reportSections.value)
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && blob) {
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `S4J_半导体特气安全分析_${store.reportRunId || store.run?.id}.pdf`
      link.click()
      URL.revokeObjectURL(url)
    }
    notifySuccess('PDF 报告已导出')
  } catch (error) {
    notifyCaught(error, store.reportError || 'PDF 报告导出失败')
  }
}
async function runUncertaintyV2() {
  const targetRunId = store.run?.id
  if (!targetRunId) return
  const requestId = ++uncertaintyRequestId
  uncertaintyStatus.value = 'loading'
  uncertaintyError.value = ''
  try {
    const response = await runUncertainty(targetRunId)
    if (requestId !== uncertaintyRequestId || store.run?.id !== targetRunId) return
    const result = response.uncertainty || response
    uncertainty.value = result
    uncertaintyStatus.value = 'complete'
    store.run = { ...store.run, result: { ...(store.run.result || {}), uncertainty: result } }
  } catch (error) {
    if (requestId !== uncertaintyRequestId || store.run?.id !== targetRunId) return
    uncertaintyStatus.value = 'failed'
    uncertaintyError.value = error?.message || '不确定性分析失败'
    notifyCaught(error, uncertaintyError.value)
  }
}
async function rescanTradeoff(payload) {
  if (!store.run?.id) return
  try {
    const response = await runTradeoff(store.run.id, payload)
    const incoming = response.tradeoff || response
    const previous = store.run.result?.tradeoff || null
    const tradeoff = Array.isArray(incoming?.candidates) && incoming.candidates.length
      ? incoming
      : mergeTradeoff(previous, incoming)
    store.run = { ...store.run, result: { ...store.run.result, tradeoff } }
  } catch (error) {
    notifyCaught(error, '联锁权衡扫描失败')
  }
}
async function exportKnowledgePackFile() {
  try {
    const blob = await exportKnowledgePack()
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && blob) {
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'S4J_knowledge.s4jpack'
      link.click()
      URL.revokeObjectURL(url)
    }
    notifySuccess('知识包已导出')
  } catch (error) {
    notifyCaught(error, '知识包导出失败')
  }
}
function readFileBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const text = String(reader.result || '')
      resolve(text.includes(',') ? text.slice(text.indexOf(',') + 1) : text)
    }
    reader.onerror = () => reject(reader.error || new Error('读取知识包文件失败'))
    reader.readAsDataURL(file)
  })
}
async function importKnowledgePackFile(event) {
  const file = event?.target?.files?.[0]
  if (!file) return
  try {
    const confirmed = typeof window === 'undefined' || typeof window.confirm !== 'function' || window.confirm('导入将覆盖本机知识包归档（金标/补档），是否继续？')
    if (!confirmed) return
    const base64 = await readFileBase64(file)
    await importKnowledgePack(base64, 'IMPORT_S4JPACK')
    notifySuccess('知识包已导入')
  } catch (error) {
    notifyCaught(error, '知识包导入失败')
  } finally {
    if (event?.target) event.target.value = ''
  }
}
</script>

<template>
  <section class="special-gas-workspace" aria-labelledby="special-gas-title">
    <header class="special-gas-heading">
      <div><span class="eyebrow">半导体特气 · 安全分析</span><h2 id="special-gas-title">半导体特气安全工作台</h2></div>
      <span class="status-chip">研究级工程分析 · 仿真数据不代表现场观测</span>
      <button type="button" @click="copilotOpen = true">打开情境副驾</button>
    </header>
    <SpecialGasBoundaryNotice />
    <div v-if="store.loading" class="special-gas-data-state"><S4jLoading text="正在加载特气物质和设备目录…" /></div>
    <div v-else-if="store.error" class="special-gas-data-state special-gas-data-state--error" role="alert">
      <strong>特气目录加载失败</strong>
      <span>{{ store.error }}</span>
      <small>请确认已登录、后端服务已启动且当前账号具有工作台读取权限。</small>
    </div>
    <div v-else-if="store.step === 'scenario' && (!store.catalog.materials.length || !store.catalog.equipment.length)" class="special-gas-data-state" role="status">
      <strong>特气目录暂无可用数据</strong>
      <span>需要物质和设备模板后才能保存分析场景。</span>
    </div>
    <SpecialGasStepBar :step="store.step" @change="store.step = $event; syncHash()" />
    <div :class="['special-gas-layout', { 'special-gas-layout--result': resultStep, 'summary-collapsed': resultStep && summaryCollapsed }]">
      <aside v-if="!resultStep" class="special-gas-input">
        <SpecialGasScenarioForm v-if="store.step === 'scenario'" :draft="store.draft || defaultDraft" :materials="store.catalog.materials" :equipment="store.catalog.equipment" @update:draft="store.setDraft" @save="saveScenario" />
        <SpecialGasTelemetryPanel
          v-else
          :snapshot="telemetrySnapshot"
          :loading="store.loading"
          :replay-status="store.telemetryStatus"
          :replay-error="store.telemetryError"
          @load-simulation="loadSimulationTelemetry"
          @load-file-replay="loadFileReplayTelemetry"
          @replay="validateReplay()"
        />
      </aside>
      <aside v-else class="special-gas-summary" aria-label="当前工况参数摘要">
        <button type="button" @click="summaryCollapsed = !summaryCollapsed">{{ summaryCollapsed ? '展开工况摘要' : '收起工况摘要' }}</button>
        <div v-if="!summaryCollapsed">
          <h3>当前工况</h3>
          <dl>
            <div><dt>物质</dt><dd>{{ materialLabel }}</dd></div>
            <div><dt>泄漏口径</dt><dd>{{ quantityText(activeDraft.leak?.diameter) }}</dd></div>
            <div><dt>上游压力</dt><dd>{{ quantityText(activeDraft.leak?.upstreamPressure) }}</dd></div>
            <div><dt>下游压力</dt><dd>{{ quantityText(activeDraft.leak?.downstreamPressure) }}</dd></div>
            <div><dt>排风量</dt><dd>{{ quantityText(activeDraft.environment?.exhaustFlow) }}</dd></div>
          </dl>
          <button type="button" @click="store.step = 'scenario'; syncHash()">返回修改参数</button>
          <button type="button" @click="store.cloneAsCompare()">克隆为对照工况 B</button>
          <label for="quick-exhaust">排风量微调</label>
          <input id="quick-exhaust" type="number" :value="activeDraft.environment?.exhaustFlow?.value" @change="store.applyQuickTweak('environment.exhaustFlow.value', Number($event.target.value))" />
          <label for="quick-diameter">孔径微调</label>
          <input id="quick-diameter" type="number" :value="activeDraft.leak?.diameter?.value" @change="store.applyQuickTweak('leak.diameter.value', Number($event.target.value))" />
          <label for="quick-pressure">压力微调</label>
          <input id="quick-pressure" type="number" :value="activeDraft.leak?.upstreamPressure?.value" @change="store.applyQuickTweak('leak.upstreamPressure.value', Number($event.target.value))" />
          <label for="quick-shutdown">切断延迟微调</label>
          <input id="quick-shutdown" type="number" :value="activeDraft.barriers?.shutdownDelaySeconds" @change="store.applyQuickTweak('barriers.shutdownDelaySeconds', Number($event.target.value))" />
          <button type="button" @click="rerunCompare">按当前参数重算</button>
          <button v-if="store.compareDraft || store.compareRun" data-exit-compare type="button" @click="store.exitCompare()">退出对照模式</button>
          <p v-if="store.compareDraft && store.baselineDraft">对照工况已建立，基准 A 参数保持不变。</p>
        </div>
      </aside>
      <main class="special-gas-main">
        <p v-if="store.run?.status === 'failed'" class="report-error" role="alert">分析失败：{{ store.run?.errorMessage || '特气计算未完成，请检查输入参数或 Python 算法运行时。' }}</p>
        <template v-if="store.step === 'scenario'">
          <p v-if="store.run?.status !== 'failed' && !store.run?.result">保存场景后启动服务端分析，结果将显示在后续步骤。</p>
          <SpecialGasResultSummary v-else-if="store.run?.status !== 'failed' && store.run?.result" :run="store.run" />
        </template>
        <template v-else-if="store.step === 'telemetry'">
          <p>遥测回放只做输入契约校验，来源保持为仿真或未经现场验证的文件回放。</p>
        </template>
        <template v-else-if="store.step === 'consequence'">
          <template v-if="store.run?.result">
            <SpecialGasResultSummary :run="store.run" />
            <ConcentrationChart :series="series" :compare-series="compareSeries" :events="store.run.result.interlock?.events || []" :shutdown-time-seconds="store.run.result.concentration?.shutdownTimeSeconds ?? store.run.result.interlock?.shutdownTimeSeconds ?? null" :thresholds="store.run.result.consequence?.thresholdCrossings || []" :max-points="600" />
            <SpecialGasConsequencePanel :consequence="store.run.result.consequence" />
            <div class="uncertainty-block">
              <button data-run-uncertainty type="button" :disabled="!store.run?.id || uncertaintyStatus === 'loading'" @click="runUncertaintyV2">{{ uncertaintyStatus === 'loading' ? '正在计算…' : '运行 LHS/Sobol 不确定性 (v2)' }}</button>
              <p v-if="uncertaintyStatus === 'failed'" class="report-error">{{ uncertaintyError }}</p>
              <template v-else-if="uncertainty">
                <p>释放流率区间：P5 {{ uncertainty.p5 }} / P50 {{ uncertainty.p50 }} / P95 {{ uncertainty.p95 }} kg/s；方法：{{ uncertainty.method || 'lhs-sobol' }}。</p>
                <p v-if="uncertainty.sensitivityRanking?.length">最敏感参数：{{ uncertainty.sensitivityRanking.slice(0, 3).map((item) => `${item.parameter} (ρ=${Number(item.spearmanRho).toFixed(2)})`).join('、') }}</p>
              </template>
            </div>
          </template>
          <p v-else>尚无服务端分析结果。</p>
        </template>
        <template v-else-if="store.step === 'barriers'">
          <template v-if="store.run?.result">
            <InterlockTimeline :events="store.run.result.interlock?.events" />
            <SpecialGasAssessmentTabs :fmea="store.run.result.fmea" :hazop="store.run.result.hazop" :lopa="store.run.result.lopa" :compliance="store.run.result.compliance" :can-write="canWrite" @open-evidence="openEvidence" @promote="openPromote" />
            <InterlockTradeoffSimulator :tradeoff="store.run.result.tradeoff" :run-id="store.run.id" @rescan="rescanTradeoff" />
            <SpecialGasCausalGraph :graph="store.run.result.graph" @open-evidence="openEvidence" />
          </template>
          <p v-else>尚无服务端屏障评估结果。</p>
        </template>
        <section v-else class="report-workspace" aria-labelledby="special-gas-report-title">
          <h2 id="special-gas-report-title">报告与证据</h2>
          <p>报告由服务端根据运行 ID 生成；研究级结果不代表现场验证，只有完成外部验证后才能正式发布。</p>
          <SpecialGasReportPreview :run="store.baselineRun || store.run" :compare-run="store.compareRun" :related-cases="store.relatedCases" @update:sections="reportSections = $event" />
          <button v-if="store.compareDraft || store.compareRun" data-exit-compare type="button" @click="store.exitCompare()">退出对照模式</button>
          <button data-report-export type="button" :disabled="!reportReady || store.reportStatus === 'exporting'" @click="exportReport">{{ store.reportStatus === 'exporting' ? '正在导出…' : '导出 DOCX 报告' }}</button>
          <button data-report-export-pdf type="button" :disabled="!reportReady || store.reportStatus === 'exporting'" @click="exportPdfReport">导出 PDF 报告</button>
          <p v-if="store.reportStatus === 'failed'" class="report-error">{{ store.reportError || '报告导出失败。' }}</p>
          <p v-else-if="!reportReady">完成一次服务端分析后才能导出报告。</p>
          <button data-knowledge-export type="button" @click="exportKnowledgePackFile">导出知识包 (.s4jpack)</button>
          <label for="knowledge-pack-import">导入知识包 (.s4jpack)</label>
          <input id="knowledge-pack-import" data-knowledge-import type="file" accept=".s4jpack" @change="importKnowledgePackFile" />
          <button v-if="store.run?.id" type="button" @click="openEvidence(store.evidence[0]?.id)">查看证据（{{ store.evidence.length }}）</button>
        </section>
      </main>
    </div>
    <SpecialGasEvidenceDrawer :open="evidenceOpen" :records="store.evidence" :related-cases="store.relatedCases" :selected-ref="selectedEvidence" @close="evidenceOpen = false" @select="selectedEvidence = $event" />
    <SpecialGasPromoteModal :open="promoteOpen" :finding-kind="promoteTarget.findingKind" :finding-ref="promoteTarget.findingRef" :title="promoteTarget.title" :can-write="canWrite" @close="promoteOpen = false" @promote-risk-point="submitPromote('risk', $event)" @promote-measure="submitPromote('measure', $event)" />
    <ContextCopilotDrawer :open="copilotOpen" :run-id="store.run?.id || ''" :can-manage="canManage" @close="copilotOpen = false" />
  </section>
</template>

<style scoped>
.special-gas-workspace { min-height: 100%; padding: 20px; color: var(--s4j-text-primary); }
.special-gas-heading { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; margin-bottom: 14px; }
.eyebrow { color: var(--s4j-accent-soft); font-size:var(--s4j-text-base); letter-spacing: .08em; }
h2 { margin: 2px 0 0; font-size: var(--s4j-text-lg); }
.status-chip { padding: 7px 10px; border: 1px solid color-mix(in srgb, var(--s4j-accent) 35%, transparent); border-radius: 999px; color: var(--s4j-accent-soft); font-size:var(--s4j-text-base); }
.special-gas-data-state { display: grid; gap: 4px; margin: 12px 0; padding: 12px 14px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); color: var(--s4j-text-secondary); background: var(--s4j-surface-overlay); font-size:var(--s4j-text-base); }.special-gas-data-state strong { color: var(--s4j-text-primary); font-size:var(--s4j-text-md); }.special-gas-data-state small { color: var(--s4j-text-muted); font-size:var(--s4j-text-base); }.special-gas-data-state--error { border-color: color-mix(in srgb, var(--risk-extreme) 40%, transparent); color: var(--risk-high); background: color-mix(in srgb, var(--s4j-danger) 16%, transparent); }.special-gas-data-state--error strong { color: var(--risk-high); }
.special-gas-layout { display: grid; grid-template-columns: minmax(300px, 360px) minmax(0, 1fr); gap: 16px; }
.special-gas-layout--result { grid-template-columns: 260px minmax(0, 1fr); }
.special-gas-layout--result.summary-collapsed { grid-template-columns: minmax(0, 1fr); }
.special-gas-input,.special-gas-main,.special-gas-summary { min-width: 0; min-height: 360px; padding: 16px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); background: var(--s4j-surface); }
.special-gas-layout--result.summary-collapsed .special-gas-summary { min-height: 0; }
.special-gas-summary { display: grid; align-content: start; gap: 12px; }
.special-gas-summary h3 { margin: 0; font-size: var(--s4j-text-md); }
.special-gas-summary dl { display: grid; gap: 8px; margin: 0; }
.special-gas-summary dl div { display: grid; gap: 2px; }
.special-gas-summary dt { color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); }
.special-gas-summary dd { margin: 0; font-size: var(--s4j-text-md); }
.special-gas-summary button { min-height: 40px; padding: 0 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); color: var(--s4j-accent-soft); background: var(--s4j-accent-bg); cursor: pointer; }
.special-gas-summary label { color: var(--s4j-text-secondary); font-size: 16px; }
.special-gas-summary input { min-height: 44px; font-size: 16px; padding: 0 10px; }
.report-workspace { display:grid; gap:14px; } .report-workspace h2 { margin:0; } .report-workspace p { margin:0; color:var(--s4j-text-secondary); } .report-workspace button { min-height:44px; padding:0 14px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); color:var(--s4j-accent-soft); background:color-mix(in srgb, var(--s4j-accent) 15%, transparent); } .report-workspace button:disabled { opacity:.45; } .report-workspace label { color:var(--s4j-text-secondary); font-size:16px; } .report-workspace input { min-height:44px; font-size:16px; padding:0 10px; } .report-success { color:var(--s4j-accent-soft) !important; } .report-error { color:var(--risk-high) !important; }
@media (max-width: 1080px) { .special-gas-layout { grid-template-columns: 1fr; } .special-gas-heading { flex-direction: column; } }
</style>
