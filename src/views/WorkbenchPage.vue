<script setup>
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref } from 'vue'
import { notifyCaught, notifyError, notifySuccess } from '@/services/notify.js'
import { useDialogA11y } from '@/composables/useDialogA11y.js'
import { useTheme } from '@/composables/useTheme'
import { resolveThemeColors } from '@/composables/useThemeColors.js'
import { useAccount } from '@/stores/account'
import { useWorkbenchOverview } from '@/stores/workbenchOverview'
import { useWorkbenchAnalysis } from '@/stores/workbenchAnalysis'
import { useWorkbenchTelemetry } from '@/stores/workbenchTelemetry'
import WorkbenchNavigation from '@/components/workbench/WorkbenchNavigation.vue'
import WorkbenchHeader from '@/components/workbench/WorkbenchHeader.vue'
import RiskCockpitPanel from '@/components/workbench/RiskCockpitPanel.vue'
import BubbleAggregateCanvas from '@/components/BubbleAggregateCanvas.vue'
import AccidentListPanel from '@/components/AccidentListPanel.vue'
import WorkbenchResultDrawer from '@/components/WorkbenchResultDrawer.vue'
import SelectedAccidentCausalGraph from '@/components/SelectedAccidentCausalGraph.vue'
import S4jLoading from '@/components/ui/S4jLoading.vue'
import S4jButton from '@/components/ui/S4jButton.vue'
import S4jConfirmDialog from '@/components/ui/S4jConfirmDialog.vue'
import { downloadWorkbenchReport } from '@/services/workbenchApi.js'

const MonitoringWarningPanel = defineAsyncComponent(() => import('@/components/workbench/MonitoringWarningPanel.vue'))
const SafetyScenarioWorkspace = defineAsyncComponent(() => import('@/components/scenario/SafetyScenarioWorkspace.vue'))
const AdvancedToolsWorkspace = defineAsyncComponent(() => import('@/components/workbench/AdvancedToolsWorkspace.vue'))
const AccidentCurationPanel = defineAsyncComponent(() => import('@/components/workbench/AccidentCurationPanel.vue'))
const SpecialGasWorkspace = defineAsyncComponent(() => import('@/features/specialGas/pages/SpecialGasWorkspace.vue'))
const AgentWorkspace = defineAsyncComponent(() => import('@/components/agent/AgentWorkspace.vue'))

const account = useAccount()
const { theme } = useTheme()
const overview = useWorkbenchOverview()
const analysis = useWorkbenchAnalysis()
const telemetry = useWorkbenchTelemetry()
const activeView = ref('overview')
const curationOpen = ref(false)
const NAV_COLLAPSED_KEY = 's4j.workbench.navigationCollapsed'

function readNavigationCollapsed() {
  if (typeof window === 'undefined') return false
  try { return window.localStorage.getItem(NAV_COLLAPSED_KEY) === 'true' } catch { return false }
}

const navCollapsed = ref(readNavigationCollapsed())
const mobileNavOpen = ref(false)
const mobileQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 720px)') : null
const isMobileLayout = ref(Boolean(mobileQuery?.matches))

function syncMobileLayout(event) {
  isMobileLayout.value = Boolean(event?.matches ?? mobileQuery?.matches)
  if (!isMobileLayout.value) mobileNavOpen.value = false
}

const resultOpen = ref(false)
const resultPreview = ref(null)
const graphRequested = ref(false)
const overviewMode = ref('board')
const graphDialogRef = ref(null)
const exporting = ref(false)
const logoutConfirmOpen = ref(false)

function reportWorkbenchError(error, fallback) {
  notifyCaught(error, fallback)
}

useDialogA11y({
  openRef: graphRequested,
  containerRef: graphDialogRef,
  onClose: () => { graphRequested.value = false },
  initialFocusSelector: '[aria-label="关闭因果图"]'
})
const bubbleData = computed(() => {
  const activeTheme = theme.value
  const accent = resolveThemeColors().accent
  if (!activeTheme) return []
  return overview.groups.map((group) => ({
    type: group.accidentType || '未分类',
    count: group.count,
    color: group.color || accent,
    top3: Array.isArray(group.top3) ? group.top3 : []
  }))
})

function resetViewportScroll() {
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }
}

const currentTitle = computed(() => {
  if (activeView.value === 'agent') return 'Agent 副驾'
  if (activeView.value === 'scenario') return '安全场景'
  if (activeView.value === 'tools') return '高级工具'
  if (activeView.value === 'special-gas') return '特气安全'
  if (activeView.value === 'monitoring') return '监测预警'
  if (activeView.value === 'search') return overview.selectedAccidentType ? `${overview.selectedAccidentType}事故检索` : '事故检索'
  return '工作台总览'
})

async function selectType(type) {
  activeView.value = 'search'
  resetViewportScroll()
  await overview.selectAccidentType(type)
}

async function openAccidentArchive(accidentId) {
  await selectAccident(accidentId)
  curationOpen.value = true
}

async function selectAccident(accidentId) {
  const row = overview.accidents.find((item) => String(item.id) === String(accidentId)) || null
  resultPreview.value = {
    id: String(accidentId),
    accidentName: row?.accidentName || '',
    accidentType: row?.accidentType || ''
  }
  overview.selectAccident(accidentId)
  resultOpen.value = true
  graphRequested.value = false
  try {
    const fallbackAccident = overview.accidents.find((item) => String(item.id) === String(accidentId)) || null
    await analysis.analyzeAccident(accidentId, { fallbackAccident })
  } catch (error) {
    reportWorkbenchError(error, analysis.error || '事故分析失败')
  }
}

async function exportReport() {
  if (exporting.value) return
  const bundle = analysis.bundle
  if (!bundle || bundle.meta?.source === 'local-fallback') return
  if (bundle.prediction?.status === 'pending' || bundle.trace?.retrieval?.status === 'pending') return
  exporting.value = true
  try {
    const blob = await downloadWorkbenchReport({
      accidentId: bundle.accident.id,
      datasetSignature: bundle.meta.datasetSignature,
      algorithmVersion: bundle.meta.algorithmVersion
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `S4J_事故安全分析报告_${bundle.accident.id}.docx`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    notifySuccess('报告已开始下载')
  } catch (cause) {
    if (cause?.name === 'AbortError') return
    const message = cause?.message || '报告导出失败'
    analysis.error = message
    notifyError(message)
  } finally {
    exporting.value = false
  }
}

async function refreshAfterCuration() {
  const accidentId = overview.selectedAccidentId
  await overview.loadOverview(overview.filters, { force: true })
  if (accidentId) await analysis.analyzeAccident(accidentId)
}

async function refreshOverview() {
  telemetry.pauseSimulation()
  overview.backToOverview()
  analysis.reset()
  resultOpen.value = false
  activeView.value = 'overview'
  resetViewportScroll()
  await overview.loadOverview(overview.filters, { force: true })
}

async function loadMonitoring() {
  await telemetry.loadCapabilities().catch((error) => reportWorkbenchError(error, '监测能力加载失败'))
  await telemetry.selectScenario(telemetry.selectedScenarioId || 'normal').catch((error) => reportWorkbenchError(error, '监测场景加载失败'))
}

async function selectMonitoringScenario(scenarioId) {
  await telemetry.selectScenario(scenarioId).catch((error) => reportWorkbenchError(error, '监测场景切换失败'))
}

async function playMonitoringSimulation() {
  await telemetry.playSimulation().catch((error) => reportWorkbenchError(error, '监测回放启动失败'))
}

function pauseMonitoringSimulation() {
  telemetry.pauseSimulation()
}

async function advanceMonitoringSimulation() {
  await telemetry.advanceSimulation().catch((error) => reportWorkbenchError(error, '监测回放推进失败'))
}

async function resetMonitoringSimulation() {
  await telemetry.resetSimulation().catch((error) => reportWorkbenchError(error, '监测回放重置失败'))
}

function monitoringTraceTarget(target) {
  const accidentId = target?.accidentId || target?.caseId || target?.caseIds?.[0] || target?.supportingCaseIds?.[0]
  if (accidentId != null) selectAccident(accidentId)
}

function monitoringGraphTarget(target) {
  const accidentId = target?.accidentId || target?.caseId || target?.caseIds?.[0] || target?.supportingCaseIds?.[0]
  if (accidentId != null) {
    selectAccident(accidentId).then(() => { graphRequested.value = true }).catch((error) => reportWorkbenchError(error, '因果图打开失败'))
  }
}

function toggleNavigation() {
  if (isMobileLayout.value) {
    mobileNavOpen.value = !mobileNavOpen.value
    return
  }
  navCollapsed.value = !navCollapsed.value
  try { window.localStorage.setItem(NAV_COLLAPSED_KEY, String(navCollapsed.value)) } catch { /* 浏览器禁用存储时仍保持本次会话状态。 */ }
}

async function activateView(view) {
  if (activeView.value === 'monitoring' && view !== 'monitoring') telemetry.pauseSimulation()
  mobileNavOpen.value = false
  activeView.value = view
  resultOpen.value = false
  graphRequested.value = false
  resetViewportScroll()
  if (view === 'overview') {
    overview.backToOverview()
    await overview.loadOverview().catch((error) => reportWorkbenchError(error, '工作台总览加载失败'))
  } else if (view === 'search') {
    overview.backToOverview()
    await overview.loadAccidents().catch((error) => reportWorkbenchError(error, '事故列表加载失败'))
  } else if (view === 'monitoring') {
    await loadMonitoring()
  }
}

async function applyFilters(filters = overview.filters) {
  Object.assign(overview.filters, filters)
  if (activeView.value === 'search') await overview.loadAccidents()
  else await overview.loadOverview({ ...overview.filters })
}

function requestLogout() {
  logoutConfirmOpen.value = true
}

function confirmLogout() {
  logoutConfirmOpen.value = false
  overview.dispose()
  analysis.reset()
  telemetry.pauseSimulation()
  telemetry.reset()
  account.logout()
}

onMounted(() => {
  if (mobileQuery) {
    syncMobileLayout()
    if (typeof mobileQuery.addEventListener === 'function') mobileQuery.addEventListener('change', syncMobileLayout)
    else if (typeof mobileQuery.addListener === 'function') mobileQuery.addListener(syncMobileLayout)
  }
  // 2.2：<1080px 时侧栏默认折叠为 68px 图标态（仅本次会话，不覆盖用户偏好）
  if (!isMobileLayout.value && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1080px)').matches) {
    navCollapsed.value = true
  }
  overview.loadOverview().catch((error) => reportWorkbenchError(error, '工作台总览加载失败'))
})
onUnmounted(() => {
  if (mobileQuery) {
    if (typeof mobileQuery.removeEventListener === 'function') mobileQuery.removeEventListener('change', syncMobileLayout)
    else if (typeof mobileQuery.removeListener === 'function') mobileQuery.removeListener(syncMobileLayout)
  }
  overview.dispose(); analysis.cancel(); telemetry.pauseSimulation(); telemetry.reset()
})
</script>

<template>
  <div :class="['workbench-page', { 'navigation-collapsed': navCollapsed, 'navigation-mobile': isMobileLayout, 'navigation-mobile-open': mobileNavOpen }]">
    <WorkbenchNavigation
      :active-view="activeView"
      :collapsed="navCollapsed"
      :mobile="isMobileLayout"
      @navigate="activateView"
      @toggle="toggleNavigation"
      @logout="requestLogout"
    />
    <div v-if="isMobileLayout && mobileNavOpen" class="navigation-scrim" aria-hidden="true" @click="mobileNavOpen = false" />

    <main class="workbench-main">
      <WorkbenchHeader
        :title="currentTitle"
        :filters="overview.filters"
        :role-label="account.roleLabel"
        :filterable="activeView === 'overview' || activeView === 'search'"
        :mobile-nav="isMobileLayout"
        @toggle-mobile-nav="toggleNavigation"
        @apply-filters="applyFilters"
        @refresh="refreshOverview"
      />

      <section class="workbench-content">
        <Transition name="s4j-fade">
        <AgentWorkspace v-if="activeView === 'agent'" @open-accident="selectAccident" />
        <SafetyScenarioWorkspace v-else-if="activeView === 'scenario'" @open-accident="selectAccident" />
        <AdvancedToolsWorkspace v-else-if="activeView === 'tools'" @imported="refreshOverview" @open-accident="openAccidentArchive" />
        <SpecialGasWorkspace v-else-if="activeView === 'special-gas'" />
        <MonitoringWarningPanel
          v-else-if="activeView === 'monitoring'"
          :capabilities="telemetry.capabilities"
          :selected-scenario-id="telemetry.selectedScenarioId"
          :snapshot="telemetry.snapshot"
          :history="telemetry.history"
          :warnings="telemetry.warnings"
          :loading="telemetry.loading"
          :error="telemetry.error"
          :connection-state="telemetry.connectionState"
          :simulation-tick="telemetry.simulationTick"
          :playback-state="telemetry.playbackState"
          :simulation-error="telemetry.simulationError"
          @acknowledge="telemetry.acknowledge"
          @scenario-change="selectMonitoringScenario"
          @simulation-play="playMonitoringSimulation"
          @simulation-pause="pauseMonitoringSimulation"
          @simulation-advance="advanceMonitoringSimulation"
          @simulation-reset="resetMonitoringSimulation"
          @open-trace="monitoringTraceTarget"
          @open-graph="monitoringGraphTarget"
          @retry="loadMonitoring"
        />
        <AccidentListPanel
          v-else-if="activeView === 'search'"
          :accident-type="overview.selectedAccidentType || '全部'"
          :items="overview.accidents"
          :total="overview.total"
          :has-more="Boolean(overview.nextCursor)"
          :loading="overview.loadingList"
          :selected-id="overview.selectedAccidentId"
          @select="selectAccident"
          @load-more="overview.loadMore"
          @back="activateView('overview')"
        />
        <div v-else class="overview-workspace">
          <nav class="overview-switch" aria-label="总览视图">
            <button type="button" :aria-pressed="overviewMode === 'board'" @click="overviewMode = 'board'">态势与分布</button>
            <button type="button" :aria-pressed="overviewMode === 'bubbles'" @click="overviewMode = 'bubbles'">全幅类型气泡</button>
          </nav>
          <RiskCockpitPanel
            v-show="overviewMode === 'board'"
            :summary="overview.historicalRisk"
            :groups="overview.groups"
            :loading="overview.loadingOverview"
            :error="overview.error"
            @select-accident="selectAccident"
            @retry="overview.loadOverview(overview.filters, { force: true })"
          />

          <section :class="['aggregate-section', { 'aggregate-section--full': overviewMode === 'bubbles' }]" aria-labelledby="accident-type-aggregate-title">
            <header class="aggregate-section__header">
              <div>
                <span class="section-eyebrow">历史事故库 · 类型分布</span>
                <h2 id="accident-type-aggregate-title">事故类型聚合</h2>
              </div>
              <span>点击气泡或右侧列表进入类型检索</span>
            </header>
            <div class="aggregate-stage">
              <BubbleAggregateCanvas :bubble-data="bubbleData" @drilldown="selectType" />
              <div v-if="overview.loadingOverview" class="stage-message"><S4jLoading text="正在加载事故类型聚合…" /></div>
              <div v-else-if="overview.error" class="stage-error">
                <strong>事故类型聚合暂不可用</strong><span>{{ overview.error }}</span><S4jButton size="sm" variant="primary" @click="overview.loadOverview(overview.filters, { force: true })">重新加载</S4jButton>
              </div>
              <div class="overview-legend"><span>气泡大小 = 事故数量</span><i /><span>颜色 = 风险等级</span><i class="risk" /><span>最多 14 类</span></div>
            </div>
          </section>
        </div>
        </Transition>
      </section>

      <div v-if="analysis.error" class="analysis-error" role="alert">{{ analysis.error }}</div>
    </main>

    <WorkbenchResultDrawer
      :open="resultOpen"
      :bundle="analysis.bundle"
      :preview="resultPreview"
      :loading="analysis.loading"
      :exporting="exporting"
      @close="resultOpen = false"
      @open-graph="graphRequested = true"
      @export="exportReport"
      @edit-archive="curationOpen = true"
    />

    <AccidentCurationPanel
      :open="curationOpen"
      :accident-id="overview.selectedAccidentId || resultPreview?.id || ''"
      :can-edit="account.hasPermission('data.edit')"
      :can-export="account.hasPermission('report.export')"
      @close="curationOpen = false"
      @saved="refreshAfterCuration"
    />

    <div v-if="graphRequested" class="graph-placeholder" @click.self="graphRequested = false">
      <section ref="graphDialogRef" class="graph-dialog" role="dialog" aria-modal="true" aria-labelledby="causal-graph-title">
        <header class="graph-dialog-header">
          <div><span>事故溯源证据视图</span><h2 id="causal-graph-title">单事故因果图</h2></div>
          <S4jButton size="sm" aria-label="关闭因果图" @click="graphRequested = false">关闭</S4jButton>
        </header>
        <div class="graph-dialog-body">
          <SelectedAccidentCausalGraph :active="graphRequested" :graph="analysis.trace?.graph || { nodes: [], edges: [] }" />
        </div>
      </section>
    </div>
    <S4jConfirmDialog
      :open="logoutConfirmOpen"
      title="退出登录"
      message="将结束当前本机会话，并停止正在进行的分析。"
      confirm-text="退出"
      cancel-text="留下"
      danger
      @confirm="confirmLogout"
      @cancel="logoutConfirmOpen = false"
    />
  </div>
</template>

<style scoped>
.workbench-page { min-height: 100vh; color: var(--s4j-text-primary); background: var(--s4j-bg); }
.workbench-main { min-height: 100vh; margin-left: 232px; display: flex; flex-direction: column; transition: margin-left var(--s4j-duration-normal) var(--s4j-ease-expo); }.navigation-collapsed .workbench-main { margin-left: 64px; }
.navigation-scrim { display: none; }
/* 2.2：<720px 时侧栏变为 overlay 抽屉，不再挤压内容 */
.navigation-mobile .workbench-main { margin-left: 0; }
.navigation-mobile .workbench-navigation { transform: translateX(-105%); transition: transform var(--s4j-duration-normal) var(--s4j-ease-expo); }
.navigation-mobile.navigation-mobile-open .workbench-navigation { transform: translateX(0); box-shadow: var(--s4j-shadow-panel); }
.navigation-mobile .navigation-scrim { display: block; position: fixed; inset: 0; z-index: calc(var(--z-index-nav) - 1); background: var(--s4j-scrim); }
.navigation-mobile .analysis-error { left: 18px; }
/* 主区：超宽屏限宽居中，内容间距走 space-6/8 节奏 */
.workbench-content { flex: 1; min-height: 0; height: calc(100vh - 72px); overflow: auto; }
.workbench-content > * { max-width: 1680px; margin-left: auto; margin-right: auto; }
.overview-workspace { min-height: 100%; padding: var(--s4j-space-2) 0 var(--s4j-space-8); }.overview-switch { display: flex; gap: 8px; margin: 8px var(--s4j-space-6) 0; }.overview-switch button { min-height: 40px; padding: 0 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); color: var(--s4j-text-secondary); cursor: pointer; }.overview-switch button[aria-pressed="true"] { border-color: color-mix(in srgb, var(--s4j-accent) 55%, transparent); color: var(--s4j-accent-soft); background: var(--s4j-accent-bg); }.aggregate-section { margin: var(--s4j-space-3) var(--s4j-space-6) 0; overflow: hidden; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); background: color-mix(in srgb, var(--s4j-surface) 72%, transparent); box-shadow: inset 0 1px 0 var(--s4j-highlight-line); }.aggregate-section__header { display:flex; align-items:flex-end; justify-content:space-between; gap:16px; padding:16px 18px 10px; }.aggregate-section__header h2 { margin:4px 0 0; font-size:var(--s4j-text-lg); font-weight:var(--s4j-font-weight-bold); letter-spacing:-0.01em; }.aggregate-section__header>span { color:var(--s4j-text-secondary); font-size:var(--s4j-text-sm); }.section-eyebrow { color:var(--s4j-accent); font-family:var(--s4j-font-mono); font-size:var(--s4j-text-xs); letter-spacing:.08em; }.aggregate-stage { position: relative; height: 320px; min-height: 260px; overflow: hidden; }.aggregate-section--full .aggregate-stage { height: calc(100vh - 210px); min-height: 420px; }
.stage-message,.stage-error { position: absolute; inset: 0; display: grid; place-content: center; gap: 8px; text-align: center; background: color-mix(in srgb, var(--s4j-bg) 76%, transparent); }.stage-error span { color: var(--s4j-text-secondary); }.stage-error :deep(.s4j-button) { justify-self: center; margin-top: 8px; }
.overview-legend { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; padding: 8px 14px; border: 1px solid var(--s4j-border); border-radius: 999px; background: color-mix(in srgb, var(--s4j-surface) 90%, transparent); color: var(--s4j-text-soft); font-size:var(--s4j-text-base); }.overview-legend i { width: 8px; height: 8px; border-radius: 50%; background: var(--s4j-accent); }.overview-legend i.risk { background: var(--risk-extreme); }
.analysis-error { position: fixed; left: 252px; bottom: 18px; z-index: var(--z-index-notification); max-width: 480px; padding: 11px 14px; border: 1px solid color-mix(in srgb, var(--s4j-danger) 35%, transparent); border-radius: var(--s4j-radius-control); background: color-mix(in srgb, var(--s4j-danger) 22%, var(--s4j-surface)); color: var(--risk-high); font-size:var(--s4j-text-md); transition: left var(--s4j-duration-normal) var(--s4j-ease-expo); }
/* v1.2（U6）：导航折叠时 left 联动，避免错误提示漂浮在内容区外 */
.navigation-collapsed .analysis-error { left: 84px; }
.graph-placeholder { position: fixed; inset: 0; z-index: var(--z-index-modal); display: grid; place-items: center; padding: 24px; background: var(--s4j-scrim); }.graph-dialog { width: min(1120px,90vw); height: min(720px,86vh); display:flex; flex-direction:column; overflow:hidden; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); background: var(--s4j-surface); box-shadow:var(--s4j-shadow-panel); }.graph-dialog-header { flex:0 0 auto; display:flex; align-items:center; justify-content:space-between; gap:16px; min-height:68px; padding:10px 16px; border-bottom:1px solid var(--s4j-border); }.graph-dialog-header span { color:var(--s4j-accent); font-family:var(--s4j-font-mono); font-size:var(--s4j-text-sm); letter-spacing:.08em; }.graph-dialog-header h2 { margin:2px 0 0; font-size:var(--s4j-text-lg); font-weight:var(--s4j-font-weight-bold); }.graph-dialog-body { flex:1; min-height:0; padding:14px; }
@media (prefers-reduced-motion: reduce) { *,*::before,*::after { scroll-behavior: auto!important; transition: none!important; animation: none!important; } }
</style>
