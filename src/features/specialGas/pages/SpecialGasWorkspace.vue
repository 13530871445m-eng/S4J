<script setup>
import { computed, onMounted, ref } from 'vue'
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
import S4jLoading from '@/components/ui/S4jLoading.vue'
import { useSpecialGasWorkspaceStore } from '../stores/specialGasWorkspace.js'

const store = useSpecialGasWorkspaceStore()
const evidenceOpen = ref(false)
const selectedEvidence = ref('')
const simulationSnapshot = { provider: 'simulation', sourceType: 'simulation', quality: 'synthetic', scenarioId: 'connection-leak', seed: 20260714, generatedAt: '2026-07-14T00:00:00.000Z', signals: [] }
const defaultDraft = { materialId: 'hydrogen-v1', equipmentTemplateId: 'gas-cabinet-v1', leak: { diameter: { value: 2, unit: 'mm' }, upstreamPressure: { value: 0.8, unit: 'MPa' }, downstreamPressure: { value: 101325, unit: 'Pa' }, temperature: { value: 25, unit: 'C' }, dischargeCoefficient: 0.72 }, environment: { cabinetVolume: { value: 1.2, unit: 'm3' }, roomVolume: { value: 80, unit: 'm3' }, exhaustFlow: { value: 720, unit: 'm3/h' } }, telemetry: simulationSnapshot, barriers: { detectorDelaySeconds: 2, shutdownDelaySeconds: 3, tailGasRemovalEfficiency: 0.8 } }
const series = computed(() => { const result = store.run?.result?.concentration || {}; return (result.timeSeconds || []).map((time, index) => ({ timeSeconds: time, cabinetPpm: result.cabinetPpm?.[index] || 0, roomPpm: result.roomPpm?.[index] || 0 })) })
const telemetrySnapshot = computed(() => store.telemetryReplay || simulationSnapshot)
const reportReady = computed(() => Boolean(store.run?.id))
onMounted(() => { store.setDraft(defaultDraft); store.loadCatalog().catch(() => {}) })
async function saveScenario() { const scenario = await store.saveScenario(); if (scenario?.id) await store.runAnalysis(scenario.id) }
async function openEvidence(reference) { selectedEvidence.value = reference || ''; await store.openEvidence(); evidenceOpen.value = true }
async function validateReplay() { await store.validateTelemetryReplay(telemetrySnapshot.value.signals || []).catch(() => {}) }
async function exportReport() {
  try {
    const blob = await store.downloadReport()
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && blob) {
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `S4J_半导体特气安全分析_${store.run.id}.docx`
      link.click()
      URL.revokeObjectURL(url)
    }
  } catch {}
}
</script>

<template>
  <section class="special-gas-workspace" aria-labelledby="special-gas-title">
    <header class="special-gas-heading">
      <div><span class="eyebrow">半导体特气 · 安全分析</span><h1 id="special-gas-title">半导体特气安全工作台</h1></div>
      <span class="status-chip">研究级工程分析 · 仿真数据不代表现场观测</span>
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
    <SpecialGasStepBar :step="store.step" @change="store.step = $event" />
    <div class="special-gas-layout">
      <aside class="special-gas-input">
        <SpecialGasScenarioForm v-if="store.step === 'scenario'" :draft="store.draft || defaultDraft" :materials="store.catalog.materials" :equipment="store.catalog.equipment" @update:draft="store.setDraft" @save="saveScenario" />
        <SpecialGasTelemetryPanel v-else-if="store.step === 'telemetry'" :snapshot="telemetrySnapshot" :loading="store.loading" :replay-status="store.telemetryStatus" :replay-error="store.telemetryError" @replay="validateReplay" />
        <p v-else-if="store.step === 'consequence'">后果分析由服务端正式运行结果提供，当前工作台只负责展示。</p>
        <p v-else-if="store.step === 'barriers'">屏障评估基于已完成运行的互锁、FMEA、HAZOP 和 LOPA 结果。</p>
        <p v-else>报告、证据和导出状态来自当前分析运行，不接受前端结果注入。</p>
      </aside>
      <main class="special-gas-main">
        <template v-if="store.step === 'scenario'">
          <p v-if="!store.run?.result">保存场景后启动服务端分析，结果将显示在后续步骤。</p>
          <SpecialGasResultSummary v-else :run="store.run" />
        </template>
        <template v-else-if="store.step === 'telemetry'">
          <p>遥测回放只做输入契约校验，来源保持为仿真或未经现场验证的文件回放。</p>
        </template>
        <template v-else-if="store.step === 'consequence'">
          <template v-if="store.run?.result">
            <SpecialGasResultSummary :run="store.run" />
            <ConcentrationChart :series="series" :thresholds="store.run.result.consequence?.thresholdCrossings || []" :max-points="600" />
          </template>
          <p v-else>尚无服务端分析结果。</p>
        </template>
        <template v-else-if="store.step === 'barriers'">
          <template v-if="store.run?.result">
            <InterlockTimeline :events="store.run.result.interlock?.events" />
            <SpecialGasAssessmentTabs :fmea="store.run.result.fmea" :hazop="store.run.result.hazop" :lopa="store.run.result.lopa" @open-evidence="openEvidence" />
            <SpecialGasCausalGraph :graph="store.run.result.graph" @open-evidence="openEvidence" />
          </template>
          <p v-else>尚无服务端屏障评估结果。</p>
        </template>
        <section v-else class="report-workspace" aria-labelledby="special-gas-report-title">
          <h2 id="special-gas-report-title">报告与证据</h2>
          <p>报告由服务端根据运行 ID 生成；研究级结果不代表现场验证，只有完成外部验证后才能正式发布。</p>
          <button data-report-export type="button" :disabled="!reportReady || store.reportStatus === 'exporting'" @click="exportReport">{{ store.reportStatus === 'exporting' ? '正在导出…' : '导出 DOCX 报告' }}</button>
          <p v-if="store.reportStatus === 'exported'" class="report-success">报告已导出。</p>
          <p v-else-if="store.reportStatus === 'failed'" class="report-error">{{ store.reportError || '报告导出失败。' }}</p>
          <p v-else-if="!reportReady">完成一次服务端分析后才能导出报告。</p>
          <button v-if="store.evidence.length" type="button" @click="openEvidence(store.evidence[0].id)">查看证据（{{ store.evidence.length }}）</button>
        </section>
      </main>
    </div>
    <SpecialGasEvidenceDrawer :open="evidenceOpen" :records="store.evidence" :selected-ref="selectedEvidence" @close="evidenceOpen = false" @select="selectedEvidence = $event" />
  </section>
</template>

<style scoped>
.special-gas-workspace { min-height: 100%; padding: 20px; color: var(--s4j-text-primary); }
.special-gas-heading { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; margin-bottom: 14px; }
.eyebrow { color: var(--s4j-accent-soft); font-size: 13px; letter-spacing: .08em; }
h1 { margin: 4px 0 0; font-size: clamp(22px, 3vw, 30px); }
.status-chip { padding: 7px 10px; border: 1px solid color-mix(in srgb, var(--s4j-accent) 35%, transparent); border-radius: 999px; color: var(--s4j-accent-soft); font-size: 13px; }
.special-gas-data-state { display: grid; gap: 4px; margin: 12px 0; padding: 12px 14px; border: 1px solid var(--s4j-border); border-radius: 12px; color: var(--s4j-text-secondary); background: var(--s4j-surface-overlay); font-size: 13px; }.special-gas-data-state strong { color: var(--s4j-text-primary); font-size: 14px; }.special-gas-data-state small { color: var(--s4j-text-muted); font-size: 13px; }.special-gas-data-state--error { border-color: color-mix(in srgb, var(--risk-extreme) 40%, transparent); color: var(--risk-high); background: color-mix(in srgb, var(--s4j-danger) 16%, transparent); }.special-gas-data-state--error strong { color: var(--risk-high); }
.special-gas-layout { display: grid; grid-template-columns: minmax(300px, 360px) minmax(0, 1fr); gap: 16px; }
.special-gas-input,.special-gas-main { min-width: 0; min-height: 360px; padding: 16px; border: 1px solid var(--s4j-border); border-radius: 14px; background: var(--s4j-surface); }
.report-workspace { display:grid; gap:14px; } .report-workspace h2 { margin:0; } .report-workspace p { margin:0; color:var(--s4j-text-secondary); } .report-workspace button { min-height:44px; padding:0 14px; border:1px solid var(--s4j-border); border-radius:8px; color:var(--s4j-accent-soft); background:color-mix(in srgb, var(--s4j-accent) 15%, transparent); } .report-workspace button:disabled { opacity:.45; } .report-success { color:var(--s4j-accent-soft) !important; } .report-error { color:var(--risk-high) !important; }
@media (max-width: 1080px) { .special-gas-layout { grid-template-columns: 1fr; } .special-gas-heading { flex-direction: column; } }
</style>
