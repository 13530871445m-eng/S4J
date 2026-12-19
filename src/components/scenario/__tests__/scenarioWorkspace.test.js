// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

vi.mock('@/services/scenarioAnalysisApi.js', () => ({
  fetchScenarioCatalog: vi.fn(() => Promise.resolve({
    supportedAccidentTypes: [{ id: 'fire', label: '火灾' }],
    scenarios: [{
      id: 'test-warning', durationMs: 12000,
      sensorKeyframes: [{ atMs: 0, sensors: [{ id: 'pressure', status: 'normal', value: 1 }] }]
    }],
    barriers: []
  })),
  evaluateScenarioTrace: vi.fn(),
  evaluateScenarioWarning: vi.fn(),
  evaluateScenarioBarrier: vi.fn(),
  downloadScenarioReport: vi.fn()
}))

import WarningScenarioRunner from '../WarningScenarioRunner.vue'
import ScenarioReportExport from '../ScenarioReportExport.vue'
import ScenarioReportPrintView from '../ScenarioReportPrintView.vue'
import SafetyScenarioWorkspace from '../SafetyScenarioWorkspace.vue'
import WarningAssessmentResult from '../WarningAssessmentResult.vue'
import { useScenarioAnalysisStore } from '@/stores/scenarioAnalysis.js'

const scenario = {
  id: 'test-warning',
  durationMs: 12000,
  sensorKeyframes: [
    { atMs: 0, sensors: [{ id: 'pressure', status: 'normal', value: 1 }] },
    { atMs: 10000, sensors: [{ id: 'pressure', status: 'warning', value: 2 }] }
  ]
}

function installRaf() {
  const callbacks = []
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback) => {
    callbacks.push(callback)
    return callbacks.length
  }))
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  return {
    step(timestamp) {
      const callback = callbacks.shift()
      expect(callback).toBeTypeOf('function')
      callback(timestamp)
    }
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('scenario workbench interactions', () => {
  it('emits normal, warning, continued and reset snapshots from the deterministic runner', async () => {
    const raf = installRaf()
    const wrapper = mount(WarningScenarioRunner, { props: { scenario, running: true } })

    expect(wrapper.text()).toContain('仿真数据')
    expect(wrapper.text()).toContain('压力')
    expect(wrapper.find('[role="progressbar"]').exists()).toBe(true)
    expect(wrapper.emitted('snapshot')[0][0]).toMatchObject({ elapsedMs: 0, sensors: [{ status: 'normal' }] })
    raf.step(0)
    raf.step(10000)
    expect(wrapper.emitted('snapshot').at(-1)[0]).toMatchObject({ elapsedMs: 10000, sensors: [{ status: 'warning' }] })

    raf.step(12000)
    expect(wrapper.emitted('finished')).toHaveLength(1)
    expect(wrapper.emitted('snapshot').at(-1)[0]).toMatchObject({ elapsedMs: 12000, sensors: [{ status: 'warning' }] })

    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('reset')).toHaveLength(1)
    expect(wrapper.emitted('snapshot').at(-1)[0]).toMatchObject({ elapsedMs: 0, sensors: [{ status: 'normal' }] })
  })

  it('only exports or prints after their explicit clicks', async () => {
    setActivePinia(createPinia())
    const store = useScenarioAnalysisStore()
    const downloadReport = vi.spyOn(store, 'downloadReport').mockResolvedValue()
    const print = vi.fn()
    vi.stubGlobal('print', print)
    const exportView = mount(ScenarioReportExport)
    const printView = mount(ScenarioReportPrintView)

    expect(downloadReport).not.toHaveBeenCalled()
    expect(print).not.toHaveBeenCalled()
    await exportView.get('button').trigger('click')
    await printView.get('button').trigger('click')
    expect(downloadReport).toHaveBeenCalledTimes(1)
    expect(print).toHaveBeenCalledTimes(1)
  })

  it('keeps report actions disabled until a mode has a real result', async () => {
    setActivePinia(createPinia())
    const store = useScenarioAnalysisStore()
    const downloadReport = vi.spyOn(store, 'downloadReport').mockResolvedValue()
    const print = vi.fn()
    vi.stubGlobal('print', print)
    const exportView = mount(ScenarioReportExport, { props: { disabled: true } })
    const printView = mount(ScenarioReportPrintView, { props: { disabled: true } })

    expect(exportView.get('button').attributes()).toHaveProperty('disabled')
    expect(printView.get('button').attributes()).toHaveProperty('disabled')
    await exportView.get('button').trigger('click')
    await printView.get('button').trigger('click')
    expect(downloadReport).not.toHaveBeenCalled()
    expect(print).not.toHaveBeenCalled()
  })

  it('silently initializes a newly selected scenario without emitting a user reset', async () => {
    const wrapper = mount(WarningScenarioRunner, { props: { scenario, running: false } })
    await wrapper.setProps({
      scenario: {
        ...scenario,
        id: 'another-warning',
        sensorKeyframes: [{ atMs: 0, sensors: [{ id: 'temperature', status: 'normal', value: 20 }] }]
      }
    })

    expect(wrapper.emitted('reset')).toBeUndefined()
    expect(wrapper.emitted('snapshot').at(-1)[0]).toMatchObject({ elapsedMs: 0, sensors: [{ id: 'temperature' }] })
  })

  it('renders warning responses as readable conclusions instead of raw objects', () => {
    const wrapper = mount(WarningAssessmentResult, {
      props: {
        result: {
          status: 'prediction',
          candidateChains: [{ rank: 1, confidence: 0.82, layers: [] }],
          meta: { observedSensorIds: ['reactor-pressure'] },
          limitations: ['仅基于仿真场景和案例覆盖。']
        }
      }
    })

    expect(wrapper.text()).toContain('预警结论')
    expect(wrapper.text()).toContain('检测到异常并生成候选后果链')
    expect(wrapper.text()).toContain('异常传感器')
    expect(wrapper.text()).toContain('reactor-pressure')
    expect(wrapper.text()).not.toContain('[object Object]')
  })

  it('offers the three scenario modes without a legacy workspace escape hatch', async () => {
    setActivePinia(createPinia())
    const wrapper = mount(SafetyScenarioWorkspace)
    await Promise.resolve()

    expect(wrapper.findAll('[data-testid="scenario-mode"]')).toHaveLength(3)
    expect(wrapper.text()).toContain('事故溯源')
    expect(wrapper.text()).toContain('预警演练')
    expect(wrapper.text()).toContain('屏障评估')
    expect(wrapper.find('button[aria-label="历史图谱浏览"]').exists()).toBe(false)
    expect(wrapper.emitted('open-legacy')).toBeUndefined()
  })

  it('renders the selected task-cockpit layout with a persistent result empty state', async () => {
    setActivePinia(createPinia())
    const wrapper = mount(SafetyScenarioWorkspace)
    await Promise.resolve()

    expect(wrapper.get('.safety-scenario-workspace__title').text()).toBe('安全场景研判')
    expect(wrapper.find('.scenario-cockpit__task-panel').exists()).toBe(true)
    expect(wrapper.find('.scenario-cockpit__result-panel').exists()).toBe(true)
    expect(wrapper.find('[data-testid="scenario-empty-state"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('选择事故类型并开始溯源后')

    const source = readFileSync(path.join(process.cwd(), 'src/components/scenario/SafetyScenarioWorkspace.vue'), 'utf8')
    expect(source).toContain('grid-template-columns: minmax(340px, 390px) minmax(0, 1fr)')
    expect(source).toMatch(/\.safety-scenario-workspace__title\s*\{[^}]*font-size:\s*var\(--s4j-text-lg\)/s)
    expect(source).toMatch(/\.scenario-mode\s*\{[^}]*min-height:\s*64px/s)
    expect(source).not.toContain('<pre')
  })

  it('keeps helper text readable while fitting the trace primary action into the 720px layout budget', () => {
    const scenarioDirectory = path.join(process.cwd(), 'src/components/scenario')
    const sources = readdirSync(scenarioDirectory)
      .filter((file) => file.endsWith('.vue'))
      .map((file) => ({ file, source: readFileSync(path.join(scenarioDirectory, file), 'utf8') }))
    const undersizedText = sources
      .filter(({ source }) => /font-size:\s*(?:11|12)px/.test(source))
      .map(({ file }) => file)

    expect(undersizedText).toEqual([])

    const workspaceSource = sources.find(({ file }) => file === 'SafetyScenarioWorkspace.vue').source
    const selectorSource = sources.find(({ file }) => file === 'ScenarioTypeSelector.vue').source
    const formSource = sources.find(({ file }) => file === 'TraceEvidenceForm.vue').source

    expect(workspaceSource).toMatch(/\.safety-scenario-workspace\s*\{[^}]*padding:\s*16px/s)
    expect(workspaceSource).toMatch(/\.scenario-mode\s*\{[^}]*min-height:\s*64px[^}]*padding:\s*8px 14px/s)
    expect(workspaceSource).toMatch(/\.scenario-cockpit__task-panel\s*\{[^}]*padding:\s*14px/s)
    expect(workspaceSource).toMatch(/\.scenario-primary-actions button\s*\{[^}]*min-height:\s*44px/s)
    expect(selectorSource).toMatch(/\.scenario-type-selector\s*\{[^}]*margin:\s*10px 0 0/s)
    expect(selectorSource).toMatch(/\.scenario-type-selector__options\s*\{[^}]*gap:\s*6px/s)
    expect(formSource).toMatch(/\.trace-evidence-form\s*\{[^}]*margin-top:\s*10px[^}]*padding-top:\s*10px/s)
  })

  it('resets volatile store state without dropping the selected warning scenario', async () => {
    setActivePinia(createPinia())
    const store = useScenarioAnalysisStore()
    const resetWarning = vi.spyOn(store, 'resetWarning')
    store.catalog = { supportedAccidentTypes: [], scenarios: [scenario], barriers: [] }
    store.setMode('warning')
    const wrapper = mount(SafetyScenarioWorkspace)
    await wrapper.vm.$nextTick()

    const resetButton = wrapper.findAll('button').find((button) => button.text() === '重置演练')
    expect(resetButton).toBeDefined()
    await resetButton.trigger('click')
    expect(resetWarning).toHaveBeenCalledTimes(1)
    expect(store.activeMode).toBe('warning')
  })

  it('forwards trace supporting accidents to the workbench', async () => {
    setActivePinia(createPinia())
    const store = useScenarioAnalysisStore()
    store.catalog = { supportedAccidentTypes: [], scenarios: [], barriers: [] }
    store.traceResult = {
      status: 'complete',
      candidateChains: [{ rank: 1, support: { matchedCaseIds: ['101'] }, layers: [] }]
    }
    const wrapper = mount(SafetyScenarioWorkspace)
    await wrapper.vm.$nextTick()

    await wrapper.get('[data-open-accident="101"]').trigger('click')
    expect(wrapper.emitted('open-accident')).toEqual([['101']])
  })
})
