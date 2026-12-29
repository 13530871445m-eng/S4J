// @vitest-environment happy-dom
import { nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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
  downloadSpecialGasReport: vi.fn(async () => new Blob(['docx'])),
  listRelatedCases: vi.fn(async () => ({ items: [] })),
  promoteRiskPoint: vi.fn(),
  promoteMeasure: vi.fn()
}))

describe('special gas workspace page', () => {
  beforeEach(() => { setActivePinia(createPinia()); vi.clearAllMocks(); resetToastStore() })

  it('shows catalog load failures instead of leaving the workspace silently empty', async () => {
    api.listMaterials.mockRejectedValueOnce(new Error('目录接口未授权'))
    const wrapper = mount(SpecialGasWorkspace, { global: { stubs: { SpecialGasScenarioForm: true, SpecialGasTelemetryPanel: true, SpecialGasResultSummary: true, ConcentrationChart: true, InterlockTimeline: true, SpecialGasAssessmentTabs: true, SpecialGasCausalGraph: true, SpecialGasEvidenceDrawer: true } } })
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
    const wrapper = mount(SpecialGasWorkspace, {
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
    api.getAnalysisRun.mockResolvedValueOnce({ run: { id: 'run-2', status: 'failed' } })
    const wrapper = mount(SpecialGasWorkspace, {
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
  })

  it('renders the report step with a runId-only export and shows completion state', async () => {
    const store = useSpecialGasWorkspaceStore()
    store.run = { id: 'run-1', status: 'complete', result: { concentration: { roomPpm: [0] } } }
    const wrapper = mount(SpecialGasWorkspace, { global: { stubs: { SpecialGasScenarioForm: true, SpecialGasTelemetryPanel: true, SpecialGasResultSummary: true, ConcentrationChart: true, InterlockTimeline: true, SpecialGasAssessmentTabs: true, SpecialGasCausalGraph: true, SpecialGasEvidenceDrawer: true } } })
    store.step = 'report'
    await nextTick()
    expect(wrapper.get('[data-report-export]').text()).toContain('导出')
    await wrapper.get('[data-report-export]').trigger('click')
    await nextTick()
    expect(toastStore.state.items.some((item) => item.level === 'success' && item.message === '报告已导出')).toBe(true)
  })
})
