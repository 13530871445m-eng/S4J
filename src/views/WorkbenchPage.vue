<script setup>
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref } from 'vue'
import { notifyCaught, notifyError, notifySuccess } from '@/services/notify.js'
import { useDialogA11y } from '@/composables/useDialogA11y.js'
import { useTheme } from '@/composables/useTheme'
import { resolveThemeColors } from '@/composables/useThemeColors.js'
import { useAccount } from '@/stores/account'
import { useWorkbenchOverview } from '@/stores/workbenchOverview'
import { useWorkbenchAnalysis } from '@/stores/workbenchAnalysis'
import WorkbenchNavigation from '@/components/workbench/WorkbenchNavigation.vue'
import WorkbenchHeader from '@/components/workbench/WorkbenchHeader.vue'
import RiskCockpitPanel from '@/components/workbench/RiskCockpitPanel.vue'
import BubbleAggregateCanvas from '@/components/BubbleAggregateCanvas.vue'
import AccidentListPanel from '@/components/AccidentListPanel.vue'
import WorkbenchResultDrawer from '@/components/WorkbenchResultDrawer.vue'
import S4jLoading from '@/components/ui/S4jLoading.vue'
import S4jButton from '@/components/ui/S4jButton.vue'
import S4jConfirmDialog from '@/components/ui/S4jConfirmDialog.vue'
import { downloadWorkbenchReport } from '@/services/workbenchApi.js'

const SelectedAccidentCausalGraph = defineAsyncComponent(() => import('@/components/SelectedAccidentCausalGraph.vue'))
const SafetyScenarioWorkspace = defineAsyncComponent(() => import('@/components/scenario/SafetyScenarioWorkspace.vue'))
const RiskPointWorkbenchPanel = defineAsyncComponent(() => import('@/components/workbench/RiskPointWorkbenchPanel.vue'))
const GlobalMeasuresBoard = defineAsyncComponent(() => import('@/components/workbench/GlobalMeasuresBoard.vue'))
const AdvancedToolsWorkspace = defineAsyncComponent(() => import('@/components/workbench/AdvancedToolsWorkspace.vue'))
const AccidentCurationPanel = defineAsyncComponent(() => import('@/components/workbench/AccidentCurationPanel.vue'))
const SpecialGasWorkspace = defineAsyncComponent(() => import('@/features/specialGas/pages/SpecialGasWorkspace.vue'))
const AgentWorkspace = defineAsyncComponent(() => import('@/components/agent/AgentWorkspace.vue'))

const account = useAccount()
const { theme } = useTheme()
const overview = useWorkbenchOverview()
const analysis = useWorkbenchAnalysis()
const activeView = ref('special-gas')
const lastNonAgentView = ref('special-gas')
const ledgerTab = ref('risk-points')
const accidentsMode = ref('board')
const overviewLoaded = ref(false)
const curationOpen = ref(false)
const curationQueueIds = ref([])
const curationQueueIndex = ref(-1)
const reviewInitialTool = ref('')
const reviewViewKey = ref(0)
const toolsInitialTool = ref('')
const toolsViewKey = ref(0)
const contentRef = ref(null)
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
  if (contentRef.value && typeof contentRef.value.scrollTo === 'function') {
    contentRef.value.scrollTo({ top: 0, behavior: 'auto' })
  } else if (contentRef.value) {
    contentRef.value.scrollTop = 0
  }
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }
}

const currentTitle = computed(() => {
  if (activeView.value === 'agent') return 'AI 副驾'
  if (activeView.value === 'special-gas') return '特气诊断'
  if (activeView.value === 'ledger') return '风险台账与整改'
  if (activeView.value === 'review') return '专家复核与验证'
  if (activeView.value === 'tools') return '系统与数据管理'
  if (activeView.value === 'accidents') {
    if (accidentsMode.value === 'list') {
      return overview.selectedAccidentType ? `${overview.selectedAccidentType}事故检索` : '历史事故检索'
    }
    return '历史事故证据库'
  }
  return '特气诊断'
})

async function ensureOverviewLoaded(force = false) {
  if (overviewLoaded.value && !force) return
  overviewLoaded.value = true
  await overview.loadOverview(overview.filters, { force }).catch((error) => {
    overviewLoaded.value = false
    reportWorkbenchError(error, '历史事故库加载失败')
  })
}

async function selectType(type) {
  activeView.value = 'accidents'
  accidentsMode.value = 'list'
  resetViewportScroll()
  await overview.selectAccidentType(type)
}

async function switchAccidentsMode(mode) {
  accidentsMode.value = mode
  resetViewportScroll()
  if (mode === 'list') {
    overview.backToOverview()
    await overview.loadAccidents().catch((error) => reportWorkbenchError(error, '事故列表加载失败'))
  } else {
    overview.backToOverview()
    await ensureOverviewLoaded()
  }
}

function startCurationQueueSession(session = {}) {
  const ids = Array.isArray(session.ids) ? session.ids.map((id) => String(id)) : []
  curationQueueIds.value = ids
  const currentId = String(session.currentId || '')
  const index = ids.indexOf(currentId)
  curationQueueIndex.value = index >= 0 ? index : (ids.length ? 0 : -1)
}

function clearCurationQueueSession() {
  curationQueueIds.value = []
  curationQueueIndex.value = -1
}

async function openAccidentArchive(accidentId) {
  await selectAccident(accidentId)
  curationOpen.value = true
}

async function openCurationQueueNeighbor(offset) {
  const nextIndex = curationQueueIndex.value + offset
  const nextId = curationQueueIds.value[nextIndex]
  if (!nextId) return
  curationQueueIndex.value = nextIndex
  await openAccidentArchive(nextId)
}

function closeCurationPanel() {
  curationOpen.value = false
  if (curationQueueIds.value.length) {
    reviewInitialTool.value = 'curation'
    reviewViewKey.value += 1
    activeView.value = 'review'
  }
}

function openArchiveFromDrawer() {
  clearCurationQueueSession()
  reviewInitialTool.value = ''
  toolsInitialTool.value = ''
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
  overview.backToOverview()
  analysis.reset()
  resultOpen.value = false
  activeView.value = 'accidents'
  accidentsMode.value = 'board'
  resetViewportScroll()
  await ensureOverviewLoaded(true)
}

function toggleCopilot() {
  if (!account.hasPermission('agent.use')) return
  if (activeView.value === 'agent') {
    activateView(lastNonAgentView.value || 'special-gas')
  } else {
    lastNonAgentView.value = activeView.value
    activateView('agent')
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
  mobileNavOpen.value = false
  if (view !== 'review') reviewInitialTool.value = ''
  if (view !== 'tools') toolsInitialTool.value = ''
  resultOpen.value = false
  graphRequested.value = false
  resetViewportScroll()

  if (view === 'overview') {
    activeView.value = 'accidents'
    accidentsMode.value = 'board'
    overview.backToOverview()
    await ensureOverviewLoaded()
    return
  }
  if (view === 'search') {
    activeView.value = 'accidents'
    accidentsMode.value = 'list'
    overview.backToOverview()
    await overview.loadAccidents().catch((error) => reportWorkbenchError(error, '事故列表加载失败'))
    return
  }
  if (view === 'scenario') {
    activeView.value = 'ledger'
    ledgerTab.value = 'scenario'
    return
  }

  activeView.value = view
  if (view !== 'agent') lastNonAgentView.value = view

  if (view === 'accidents') {
    if (accidentsMode.value === 'list') {
      await overview.loadAccidents().catch((error) => reportWorkbenchError(error, '事故列表加载失败'))
    } else {
      overview.backToOverview()
      await ensureOverviewLoaded()
    }
  }
}

async function applyFilters(filters = overview.filters) {
  Object.assign(overview.filters, filters)
  if (activeView.value === 'accidents' && accidentsMode.value === 'list') await overview.loadAccidents()
  else await ensureOverviewLoaded(true)
}

function requestLogout() {
  logoutConfirmOpen.value = true
}

function confirmLogout() {
  logoutConfirmOpen.value = false
  overview.dispose()
  analysis.reset()
  account.logout()
}

onMounted(() => {
  if (mobileQuery) {
    syncMobileLayout()
    if (typeof mobileQuery.addEventListener === 'function') mobileQuery.addEventListener('change', syncMobileLayout)
    else if (typeof mobileQuery.addListener === 'function') mobileQuery.addListener(syncMobileLayout)
  }
  // 2.2：<1080px 时侧栏默认折叠为 64px 图标态（仅本次会话，不覆盖用户偏好）
  if (!isMobileLayout.value && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1080px)').matches) {
    navCollapsed.value = true
  }
  if (typeof window !== 'undefined' && String(window.location.hash || '').startsWith('#/special-gas')) {
    activeView.value = 'special-gas'
  }
  if (typeof window !== 'undefined') window.addEventListener('hashchange', syncSpecialGasHashView)
})
function syncSpecialGasHashView() {
  if (typeof window !== 'undefined' && String(window.location.hash || '').startsWith('#/special-gas')) {
    activeView.value = 'special-gas'
  }
}
onUnmounted(() => {
  if (typeof window !== 'undefined') window.removeEventListener('hashchange', syncSpecialGasHashView)
  if (mobileQuery) {
    if (typeof mobileQuery.removeEventListener === 'function') mobileQuery.removeEventListener('change', syncMobileLayout)
    else if (typeof mobileQuery.removeListener === 'function') mobileQuery.removeListener(syncMobileLayout)
  }
  overview.dispose(); analysis.cancel()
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
        :filterable="activeView === 'accidents'"
        :mobile-nav="isMobileLayout"
        :show-copilot="account.hasPermission('agent.use')"
        :copilot-active="activeView === 'agent'"
        @toggle-mobile-nav="toggleNavigation"
        @apply-filters="applyFilters"
        @refresh="refreshOverview"
        @open-copilot="toggleCopilot"
      />

      <section ref="contentRef" class="workbench-content">
        <Transition name="workbench-view" mode="out-in">
          <SpecialGasWorkspace v-if="activeView === 'special-gas'" />
          <section v-else-if="activeView === 'ledger'" class="ledger-workspace" aria-label="风险台账与整改">
            <div class="overview-toolbar">
              <nav class="overview-switch" aria-label="风险台账视图">
                <button type="button" :aria-pressed="ledgerTab === 'risk-points'" @click="ledgerTab = 'risk-points'">风险点与防线台账</button>
                <button type="button" :aria-pressed="ledgerTab === 'scenario'" @click="ledgerTab = 'scenario'">安全场景与屏障评估</button>
                <button type="button" :aria-pressed="ledgerTab === 'measures'" @click="ledgerTab = 'measures'">全局整改闭环</button>
              </nav>
            </div>
            <RiskPointWorkbenchPanel
              v-if="ledgerTab === 'risk-points'"
              :model-value="true"
              inline
              :can-delete="account.hasPermission('data.clear')"
            />
            <GlobalMeasuresBoard v-else-if="ledgerTab === 'measures'" />
            <SafetyScenarioWorkspace v-else @open-accident="selectAccident" />
          </section>
          <AdvancedToolsWorkspace
            v-else-if="activeView === 'review'"
            :key="`review-${reviewViewKey}`"
            section="review"
            :initial-tool="reviewInitialTool"
            @imported="refreshOverview"
            @queue-session="startCurationQueueSession"
            @open-accident="openAccidentArchive"
          />
          <AdvancedToolsWorkspace
            v-else-if="activeView === 'tools'"
            :key="`system-${toolsViewKey}`"
            section="system"
            :initial-tool="toolsInitialTool"
            @imported="refreshOverview"
            @queue-session="startCurationQueueSession"
            @open-accident="openAccidentArchive"
          />
          <AgentWorkspace v-else-if="activeView === 'agent'" @open-accident="selectAccident" />
          <div v-else class="overview-workspace">
            <div class="overview-toolbar">
              <nav class="overview-switch" aria-label="历史事故证据库视图">
                <button type="button" :aria-pressed="accidentsMode === 'board'" @click="switchAccidentsMode('board')">态势与分布</button>
                <button type="button" :aria-pressed="accidentsMode === 'bubbles'" @click="switchAccidentsMode('bubbles')">全幅类型气泡</button>
                <button type="button" :aria-pressed="accidentsMode === 'list'" @click="switchAccidentsMode('list')">事故检索列表</button>
              </nav>
            </div>
            <AccidentListPanel
              v-if="accidentsMode === 'list'"
              :accident-type="overview.selectedAccidentType || '全部'"
              :items="overview.accidents"
              :total="overview.total"
              :has-more="Boolean(overview.nextCursor)"
              :loading="overview.loadingList"
              :selected-id="overview.selectedAccidentId"
              @select="selectAccident"
              @load-more="overview.loadMore"
              @back="switchAccidentsMode('board')"
            />
            <template v-else>
              <RiskCockpitPanel
                v-show="accidentsMode === 'board'"
                :summary="overview.historicalRisk"
                :groups="overview.groups"
                :loading="overview.loadingOverview"
                :error="overview.error"
                @select-accident="selectAccident"
                @retry="overview.loadOverview(overview.filters, { force: true })"
              />

              <section :class="['aggregate-section', { 'aggregate-section--full': accidentsMode === 'bubbles' }]" aria-labelledby="accident-type-aggregate-title">
                <header class="aggregate-section__header">
                  <div>
                    <span class="section-eyebrow">TYPE-02 · 历史事故库 · 类型分布</span>
                    <h2 id="accident-type-aggregate-title">事故类型聚合</h2>
                  </div>
                  <span class="aggregate-section__hint">点击气泡或右侧列表进入类型检索</span>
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
            </template>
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
      @edit-archive="openArchiveFromDrawer"
    />

    <AccidentCurationPanel
      v-if="curationOpen"
      :open="curationOpen"
      :accident-id="overview.selectedAccidentId || resultPreview?.id || ''"
      :can-edit="account.hasPermission('data.edit')"
      :can-export="account.hasPermission('report.export')"
      :queue-ids="curationQueueIds"
      :queue-index="curationQueueIndex"
      @close="closeCurationPanel"
      @saved="refreshAfterCuration"
      @queue-prev="openCurationQueueNeighbor(-1)"
      @queue-next="openCurationQueueNeighbor(1)"
    />

    <Transition name="s4j-fade">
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
    </Transition>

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
.workbench-main {
  height: 100dvh;
  min-height: 100vh;
  margin-left: 232px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: margin-left var(--s4j-duration-normal) var(--s4j-ease-expo);
}
.navigation-collapsed .workbench-main { margin-left: 64px; }
.navigation-scrim { display: none; }
/* 2.2：<720px 时侧栏变为 overlay 抽屉，不再挤压内容 */
.navigation-mobile .workbench-main { margin-left: 0; }
.navigation-mobile .workbench-navigation { transform: translateX(-105%); transition: transform var(--s4j-duration-normal) var(--s4j-ease-expo); }
.navigation-mobile.navigation-mobile-open .workbench-navigation { transform: translateX(0); box-shadow: var(--s4j-shadow-panel); }
.navigation-mobile .navigation-scrim { display: block; position: fixed; inset: 0; z-index: calc(var(--z-index-nav) - 1); background: var(--s4j-scrim); backdrop-filter: blur(2px); }
.navigation-mobile .analysis-error { left: 18px; }
/* 主区：超宽屏限宽居中，内容独立滚动，杜绝双滚动条 */
.workbench-content { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; }
.workbench-content > * { max-width: 1680px; margin-left: auto; margin-right: auto; }
.workbench-view-enter-active { transition: opacity var(--s4j-duration-fast) var(--s4j-ease-expo); }
.workbench-view-leave-active { transition: opacity 70ms linear; }
.workbench-view-enter-from,
.workbench-view-leave-to { opacity: 0; }
.overview-workspace, .ledger-workspace { min-height: 100%; padding: var(--s4j-space-4) 0 var(--s4j-space-8); }
.overview-toolbar { display: flex; align-items: center; justify-content: space-between; padding: 0 22px; }
.overview-switch {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-card);
  background: var(--s4j-surface-muted);
}
.overview-switch button {
  min-height: 36px;
  padding: 0 14px;
  border: 1px solid transparent;
  border-radius: var(--s4j-radius-control);
  background: transparent;
  color: var(--s4j-text-secondary);
  font-size: var(--s4j-text-base);
  font-weight: var(--s4j-font-weight-medium);
  cursor: pointer;
  transition: color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo), border-color var(--s4j-duration-fast) var(--s4j-ease-expo), box-shadow var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.overview-switch button:hover:not([aria-pressed="true"]) {
  color: var(--s4j-text-primary);
  background: var(--s4j-surface-hover);
}
.overview-switch button[aria-pressed="true"] {
  border-color: var(--s4j-accent-border);
  color: var(--s4j-text-primary);
  background: var(--s4j-surface-card);
  box-shadow: var(--s4j-shadow-card);
}
.aggregate-section {
  margin: var(--s4j-space-3) 22px 0;
  overflow: hidden;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-panel);
  background: var(--s4j-surface-card);
  box-shadow: var(--s4j-shadow-card), inset 0 1px 0 var(--s4j-highlight-line);
}
.aggregate-section__header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 18px 12px;
  border-bottom: 1px solid var(--s4j-border);
}
.aggregate-section__header h2 { margin: 4px 0 0; font-size: var(--s4j-text-lg); font-weight: var(--s4j-font-weight-bold); letter-spacing: -0.01em; }
.aggregate-section__hint { color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.section-eyebrow { color: var(--s4j-accent); font-family: var(--s4j-font-mono); font-size: var(--s4j-text-xs); letter-spacing: .08em; }
.aggregate-stage { position: relative; height: 370px; min-height: 300px; overflow: hidden; }
.aggregate-section--full .aggregate-stage { height: calc(100dvh - 230px); min-height: 440px; }
.stage-message, .stage-error { position: absolute; inset: 0; display: grid; place-content: center; gap: 8px; text-align: center; background: color-mix(in srgb, var(--s4j-bg) 78%, transparent); backdrop-filter: blur(4px); }
.stage-error span { color: var(--s4j-text-secondary); }
.stage-error :deep(.s4j-button) { justify-self: center; margin-top: 8px; }
.overview-legend {
  position: absolute;
  left: 16px;
  bottom: 14px;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 7px 13px;
  border: 1px solid var(--s4j-border);
  border-radius: 999px;
  background: color-mix(in srgb, var(--s4j-surface) 90%, transparent);
  backdrop-filter: blur(10px);
  color: var(--s4j-text-soft);
  font-size: var(--s4j-text-sm);
  box-shadow: var(--s4j-shadow-card);
}
.overview-legend i { width: 8px; height: 8px; border-radius: 50%; background: var(--s4j-accent); }
.overview-legend i.risk { background: var(--risk-extreme); }
.analysis-error {
  position: fixed;
  left: 252px;
  bottom: 18px;
  z-index: var(--z-index-notification);
  max-width: 480px;
  padding: 11px 14px;
  border: 1px solid color-mix(in srgb, var(--s4j-danger) 40%, transparent);
  border-radius: var(--s4j-radius-control);
  background: color-mix(in srgb, var(--s4j-danger) 20%, var(--s4j-surface));
  color: var(--risk-high);
  font-size: var(--s4j-text-md);
  box-shadow: var(--s4j-shadow-card);
  transition: left var(--s4j-duration-normal) var(--s4j-ease-expo);
}
/* v1.2（U6）：导航折叠时 left 联动，避免错误提示漂浮在内容区外 */
.navigation-collapsed .analysis-error { left: 84px; }
.graph-placeholder {
  position: fixed;
  inset: 0;
  z-index: var(--z-index-modal);
  display: grid;
  place-items: center;
  padding: 24px;
  background: var(--s4j-scrim);
  backdrop-filter: blur(6px);
}
.graph-dialog {
  width: min(1140px, 92vw);
  height: min(740px, 86vh);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--s4j-border-strong);
  border-radius: var(--s4j-radius-panel);
  background: var(--s4j-surface);
  box-shadow: var(--s4j-shadow-panel), inset 0 1px 0 var(--s4j-highlight-line);
}
.graph-dialog-header {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 68px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--s4j-border);
}
.graph-dialog-header span { color: var(--s4j-accent); font-family: var(--s4j-font-mono); font-size: var(--s4j-text-sm); letter-spacing: .08em; }
.graph-dialog-header h2 { margin: 2px 0 0; font-size: var(--s4j-text-lg); font-weight: var(--s4j-font-weight-bold); }
.graph-dialog-body { flex: 1; min-height: 0; padding: 14px; }
@media (max-width: 720px) {
  .overview-toolbar { padding: 0 14px; }
  .aggregate-section { margin: var(--s4j-space-3) 14px 0; }
  .aggregate-section__header { flex-direction: column; align-items: flex-start; gap: 4px; }
}
@media (prefers-reduced-motion: reduce) { *,*::before,*::after { scroll-behavior: auto!important; transition: none!important; animation: none!important; } }
</style>
