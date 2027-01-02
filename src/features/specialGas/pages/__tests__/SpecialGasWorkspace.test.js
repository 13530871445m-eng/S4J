// @vitest-environment happy-dom
import { nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SpecialGasWorkspace from '../SpecialGasWorkspace.vue'
import { useSpecialGasWorkspaceStore } from '../../stores/specialGasWorkspace.js'
import { resetToastStore, toastStore } from '@/services/toastStore.js'
import * as api from '../../services/specialGasApi.js'

vi.mock('../../services/specialGasApi.js', () => ({
  listMaterials: vi.fn(async () => ({ materials: [] })),
  listEquipmentTemplates: vi.fn(async () => ({ equipment: [] })),
  listScenarios: vi.fn(async () => ({ scenarios: [] })),
  validateTelemetryReplay: vi.fn(),
  createScenario: vi.fn(),
  startAnalysisRun: vi.fn(),
  getAnalysisRun: vi.fn(),
  listRunEvidence: vi.fn(async () => ({ evidence: [] })),
  listRelatedCases: vi.fn(async () => ({ items: [] })),
  downloadSpecialGasReport: vi.fn(async () => new Blob(['docx'])),
  downloadSpecialGasReportPdf: vi.fn(async () => new Blob(['pdf'])),
  runTradeoff: vi.fn(async () => ({ tradeoff: { candidates: [] } })),
  runUncertainty: vi.fn(async () => ({ uncertainty: { p5: 0.1, p50: 0.2, p95: 0.3, sensitivityRanking: [] } })),
  exportKnowledgePack: vi.fn(async () => new Blob(['pack'])),
  importKnowledgePack: vi.fn(async () => ({ archiveCounts: { gold: 0, source: 0 } })),
  promoteRiskPoint: vi.fn(),
  promoteMeasure: vi.fn()
}))

describe('special gas workspace page', () => {
  const wrappers = []
  beforeEach(() => { setActivePinia(createPinia()); vi.clearAllMocks(); resetToastStore(); window.location.hash = '' })
  afterEach(() => { while (wrappers.length) wrappers.pop().unmount() })
  function mountWorkspace(options) {
    const wrapper = mount(SpecialGasWorkspace, options)
    wrappers.push(wrapper)
    return wrapper
  }

  it('shows catalog load failures instead of leaving the workspace silently empty', async () => {
    api.listMaterials.mockRejectedValueOnce(new Error('目录接口未授权'))
    const wrapper = mountWorkspace({ global: { stubs: { SpecialGasScenarioForm: true, SpecialGasTelemetryPanel: true, SpecialGasResultSummary: true, ConcentrationChart: true, InterlockTimeline: true, SpecialGasAssessmentTabs: true, SpecialGasCausalGraph: true, SpecialGasEvidenceDrawer: true } } })
    await flushPromises()
    expect(wrapper.text()).toContain('目录接口未授权')
  })

  it('automatically transitions to consequence step after saving and completing analysis', async () => {
    api.createScenario.mockResolvedValueOnce({ scenario: { id: 'sc-1' } })
    api.startAnalysisRun.mockResolvedValueOnce({ run: { id: 'run-1', status: 'running' } })
    api.getAnalysisRun.mockResolvedValueOnce({
      run: {
        id: 'run-1',
        status: 'complete',
        result: { concentration: { timeSeconds: [0, 10], cabinetPpm: [0, 40], roomPpm: [0, 5] }, consequence: { thresholdCrossings: [] } }
      }
    })
    const wrapper = mountWorkspace({
      global: {
        stubs: {
          SpecialGasTelemetryPanel: true,
          SpecialGasResultSummary: true,
          ConcentrationChart: true,
          InterlockTimeline: true,
          SpecialGasAssessmentTabs: true,
          SpecialGasCausalGraph: true,
          SpecialGasEvidenceDrawer: true
        }
      }
    })
    await flushPromises()
    const store = useSpecialGasWorkspaceStore()
    expect(store.step).toBe('scenario')

    await wrapper.get('form.special-gas-form').trigger('submit')
    await flushPromises()
    expect(store.step).toBe('consequence')
  })

  it('stays on scenario step when analysis finishes with failed status', async () => {
    api.createScenario.mockResolvedValueOnce({ scenario: { id: 'sc-2' } })
    api.startAnalysisRun.mockResolvedValueOnce({ run: { id: 'run-2', status: 'running' } })
    api.getAnalysisRun.mockResolvedValueOnce({ run: { id: 'run-2', status: 'failed', result: {}, errorMessage: 'Python 算法运行时不可用，特气计算未能完成。' } })
    const wrapper = mountWorkspace({
      global: {
        stubs: {
          SpecialGasTelemetryPanel: true,
          SpecialGasResultSummary: true,
          ConcentrationChart: true,
          InterlockTimeline: true,
          SpecialGasAssessmentTabs: true,
          SpecialGasCausalGraph: true,
          SpecialGasEvidenceDrawer: true
        }
      }
    })
    await flushPromises()
    const store = useSpecialGasWorkspaceStore()
    await wrapper.get('form.special-gas-form').trigger('submit')
    await flushPromises()
    expect(store.step).toBe('scenario')
    expect(wrapper.text()).toContain('分析失败')
    expect(wrapper.text()).toContain('Python 算法运行时不可用')
  })

  it('renders the report step with a runId-only export and shows completion state', async () => {
    const store = useSpecialGasWorkspaceStore()
    store.run = { id: 'run-1', status: 'complete', result: { concentration: { roomPpm: [0] } } }
    const wrapper = mountWorkspace({ global: { stubs: { SpecialGasScenarioForm: true, SpecialGasTelemetryPanel: true, SpecialGasResultSummary: true, ConcentrationChart: true, InterlockTimeline: true, SpecialGasAssessmentTabs: true, SpecialGasCausalGraph: true, SpecialGasEvidenceDrawer: true } } })
    store.step = 'report'
    await nextTick()
    expect(wrapper.get('[data-report-export]').text()).toContain('导出')
    await wrapper.get('[data-report-export]').trigger('click')
    await nextTick()
    expect(toastStore.state.items.some((item) => item.level === 'success' && item.message === '报告已导出')).toBe(true)
  })

  it('restores step and run from the special-gas hash deep link', async () => {
    window.location.hash = '#/special-gas?step=barriers&run=run-9'
    api.getAnalysisRun.mockResolvedValue({
      run: { id: 'run-9', scenarioId: 'sc-9', status: 'complete', result: { concentration: { timeSeconds: [0, 2], cabinetPpm: [0, 12], roomPpm: [0, 1] } } }
    })
    api.listScenarios.mockResolvedValue({
      scenarios: [{ id: 'sc-9', input: { original: { materialId: 'phosphine-v1', equipmentTemplateId: 'gas-cabinet-v1', leak: { diameter: { value: 0.6, unit: 'mm' } } } } }]
    })
    mountWorkspace({
      global: {
        stubs: {
          SpecialGasScenarioForm: true,
          SpecialGasTelemetryPanel: true,
          SpecialGasResultSummary: true,
          ConcentrationChart: true,
          InterlockTimeline: true,
          SpecialGasAssessmentTabs: true,
          SpecialGasCausalGraph: true,
          SpecialGasEvidenceDrawer: true
        }
      }
    })
    await flushPromises()
    const store = useSpecialGasWorkspaceStore()
    expect(store.step).toBe('barriers')
    expect(store.run.id).toBe('run-9')
    expect(store.draft.materialId).toBe('phosphine-v1')
  })

  it('keeps the restored scenario draft after leaving and remounting the workspace', async () => {
    window.location.hash = '#/special-gas?step=barriers&run=run-9'
    api.getAnalysisRun.mockResolvedValue({
      run: { id: 'run-9', scenarioId: 'sc-9', status: 'complete', result: { concentration: { timeSeconds: [0, 2], cabinetPpm: [0, 12], roomPpm: [0, 1] } } }
    })
    api.listScenarios.mockResolvedValue({
      scenarios: [{ id: 'sc-9', input: { original: { materialId: 'phosphine-v1', equipmentTemplateId: 'gas-cabinet-v1', leak: { diameter: { value: 0.6, unit: 'mm' } } } } }]
    })
    const stubs = { SpecialGasScenarioForm: true, SpecialGasTelemetryPanel: true, SpecialGasResultSummary: true, ConcentrationChart: true, InterlockTimeline: true, SpecialGasAssessmentTabs: true, SpecialGasCausalGraph: true, SpecialGasEvidenceDrawer: true }
    const first = mountWorkspace({ global: { stubs } })
    await flushPromises()
    first.unmount()
    wrappers.pop()
    mountWorkspace({ global: { stubs } })
    await flushPromises()
    const store = useSpecialGasWorkspaceStore()
    expect(store.run.id).toBe('run-9')
    expect(store.draft.materialId).toBe('phosphine-v1')
  })
})
