import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('workbench readable layout contract', () => {
  it('uses explicit list columns, compact rows and three-line titles', () => {
    const source = readFileSync('src/components/AccidentListPanel.vue', 'utf8')
    expect(source).toContain('<colgroup>')
    for (const className of ['col-name', 'col-time', 'col-risk', 'col-casualty', 'col-equipment']) {
      expect(source).toContain(`class="${className}"`)
    }
    expect(source).toMatch(/tbody tr\s*\{[^}]*height:\s*76px/s)
    expect(source).toContain('-webkit-line-clamp: 3')
  })

  it('uses a readable drawer with status, evidence and limitations instead of confidence', () => {
    const source = readFileSync('src/components/WorkbenchResultDrawer.vue', 'utf8')
    expect(source).toContain('clamp(560px, 46vw, 640px)')
    expect(source).toContain('验证状态')
    expect(source).toContain('适用限制')
    expect(source).toContain('TELEMETRY_SOURCE_LABELS')
    expect(source).toContain('设备事故发生概率')
    expect(source).not.toMatch(/结果置信度|confidence.*100|置信度/)
  })

  it('provides a keyboard-accessible accident-type list and 13px canvas labels', () => {
    const source = readFileSync('src/components/BubbleAggregateCanvas.vue', 'utf8')
    expect(source).toContain('bubble-access-list')
    expect(source).toContain('aria-label="事故类型列表"')
    expect(source).toMatch(/Math\.max\(13,/)
  })

  it('shows graph evidence and validation state without fixed confidence', () => {
    const source = readFileSync('src/components/SelectedAccidentCausalGraph.vue', 'utf8')
    expect(source).toContain('证据引用')
    expect(source).toContain('验证状态')
    expect(source).not.toContain('置信度')
    expect(source).toMatch(/font-size:\s*13px/)
  })

  it('uses a single-line workbench header and a bounded graph dialog body', () => {
    const header = readFileSync('src/components/workbench/WorkbenchHeader.vue', 'utf8')
    const page = readFileSync('src/views/WorkbenchPage.vue', 'utf8')
    expect(header).toContain("defineEmits(['apply-filters', 'refresh', 'toggle-mobile-nav'])")
    expect(header).toMatch(/min-height:\s*72px/)
    expect(page).toContain('s4j.workbench.navigationCollapsed')
    expect(page).toContain('class="graph-dialog-body"')
    expect(page).toMatch(/\.graph-dialog-body\s*\{[^}]*min-height:\s*0/s)
  })

  it('uses the historical risk cockpit as the overview entry point', () => {
    const page = readFileSync('src/views/WorkbenchPage.vue', 'utf8')
    expect(page).toContain("import RiskCockpitPanel from '@/components/workbench/RiskCockpitPanel.vue'")
    expect(page).toContain('<RiskCockpitPanel')
    expect(page).toContain(':summary="overview.historicalRisk"')
  })

  it('maps server overview groups into the bubble canvas data contract', () => {
    const page = readFileSync('src/views/WorkbenchPage.vue', 'utf8')
    expect(page).toContain('const bubbleData = computed(() =>')
    expect(page).toContain('type: group.accidentType')
    expect(page).toContain('count: group.count')
    expect(page).toContain('color: group.color')
    expect(page).toContain(':bubble-data="bubbleData"')
  })

  it('provides a dedicated monitoring and warning workspace', () => {
    const page = readFileSync('src/views/WorkbenchPage.vue', 'utf8')
    const navigation = readFileSync('src/components/workbench/WorkbenchNavigation.vue', 'utf8')
    expect(page).toContain("import('@/components/workbench/MonitoringWarningPanel.vue')")
    expect(page).toContain('<MonitoringWarningPanel')
    expect(page).not.toContain("import MonitoringWarningPanel from")
    expect(page).toContain("activeView === 'monitoring'")
    expect(navigation).not.toContain("key: 'monitoring'")
  })

  it('wires the monitoring scenario selector to the telemetry store', () => {
    const page = readFileSync('src/views/WorkbenchPage.vue', 'utf8')
    const header = readFileSync('src/components/workbench/WorkbenchHeader.vue', 'utf8')
    expect(page).toContain(':capabilities="telemetry.capabilities"')
    expect(page).toContain('@scenario-change="selectMonitoringScenario"')
    expect(page).toContain('telemetry.selectScenario(scenarioId)')
    expect(header).toContain('S4J 安全分析')
    expect(header).not.toContain('S4J SAFETY ANALYTICS')
  })

  it('wires simulation playback controls to telemetry and pauses on view exit', () => {
    const page = readFileSync('src/views/WorkbenchPage.vue', 'utf8')
    expect(page).toContain(':simulation-tick="telemetry.simulationTick"')
    expect(page).toContain(':playback-state="telemetry.playbackState"')
    expect(page).toContain(':simulation-error="telemetry.simulationError"')
    expect(page).toContain('@simulation-play="playMonitoringSimulation"')
    expect(page).toContain('@simulation-pause="pauseMonitoringSimulation"')
    expect(page).toContain('@simulation-advance="advanceMonitoringSimulation"')
    expect(page).toContain('@simulation-reset="resetMonitoringSimulation"')
    expect(page).toContain('telemetry.pauseSimulation()')
  })

  it('resets the document scroll position whenever the main workbench view changes', () => {
    const page = readFileSync('src/views/WorkbenchPage.vue', 'utf8')
    expect(page).toContain("window.scrollTo({ top: 0, behavior: 'auto' })")
    expect(page).toMatch(/async function activateView\(view\)[\s\S]*resetViewportScroll\(\)/)
  })
})
