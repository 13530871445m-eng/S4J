// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SpecialGasWorkspace from '../SpecialGasWorkspace.vue'
import { useSpecialGasWorkspaceStore } from '../../stores/specialGasWorkspace.js'
import { resetToastStore } from '@/services/toastStore.js'
import { SPECIAL_GAS_MATERIALS } from '../../../../../shared/domain/specialGas/materialCatalog.js'
import { SPECIAL_GAS_EQUIPMENT } from '../../../../../shared/domain/specialGas/equipmentCatalog.js'
import * as api from '../../services/specialGasApi.js'

vi.mock('../../services/specialGasApi.js', () => ({
  listMaterials: vi.fn(),
  listEquipmentTemplates: vi.fn(),
  listScenarios: vi.fn(),
  validateTelemetryReplay: vi.fn(),
  createScenario: vi.fn(),
  startAnalysisRun: vi.fn(),
  getAnalysisRun: vi.fn(),
  listRunEvidence: vi.fn(async () => ({ evidence: [] })),
  listRelatedCases: vi.fn(async () => ({ items: [] })),
  downloadSpecialGasReport: vi.fn(async () => new Blob(['docx'])),
  downloadSpecialGasReportPdf: vi.fn(async () => new Blob(['pdf'])),
  runTradeoff: vi.fn(),
  runUncertainty: vi.fn(),
  exportKnowledgePack: vi.fn(async () => new Blob(['pack'])),
  importKnowledgePack: vi.fn(async () => ({ archiveCounts: { gold: 0, source: 0 } })),
  promoteRiskPoint: vi.fn(),
  promoteMeasure: vi.fn()
}))

function runResult({ roomPeak = 30 } = {}) {
  return {
    status: 'research',
    modelVersion: 'special-gas-scenario-v2',
    sourceType: 'simulation',
    release: { mode: 'two-phase', massFlowKgS: 0.002, flashFraction: 0.3, vaporSourceKgS: 0.002 },
    concentration: {
      timeSeconds: [0, 10, 20],
      cabinetPpm: [0, 200, 120],
      roomPpm: [0, 10, roomPeak],
      releasedMassKg: [0, 0.01, 0.02],
      massBalanceResidualKg: [0, 0.001, 0.002],
      shutdownTimeSeconds: 12
    },
    interlock: {
      status: 'complete',
      triggered: true,
      thresholdPpm: 2,
      voting: '2oo3',
      events: [
        { kind: 'leak-detected', timeSeconds: 1, source: 'detector' },
        { kind: 'alarm', timeSeconds: 3, source: 'detector' },
        { kind: 'shutdown-command', timeSeconds: 5, source: 'shutdown' },
        { kind: 'shutdown-complete', timeSeconds: 5, source: 'shutdown' }
      ]
    },
    fmea: { rows: [{ id: 'pigtail', component: '盘管接头', failureMode: 'connection leak', severity: 8, occurrence: 4, detectability: 3, rankingScore: 96, evidenceRefs: ['gb-50646-2020'] }] },
    hazop: { deviations: [{ id: 'h1', parameter: 'concentration', guideword: 'more', deviation: '浓度升高', consequences: ['柜内越阈'], safeguards: ['detector-v1'], evidenceRefs: ['gb-t-50493-2019'], sourceRef: 'gb-t-50493-2019', sourceLocator: 'loc' }] },
    lopa: { status: 'complete', initiatingFrequencyPerYear: 0.1, modifiedFrequencyPerYear: 0.1, mitigatedFrequencyPerYear: 0.0001, ipls: [{ id: 'detector-v1', pfd: 0.1, independentGroup: 'gds' }], independenceViolations: [] },
    consequence: {
      status: 'complete',
      materialId: 'phosphine-v1',
      zone: 'room',
      peakObservedPpm: roomPeak,
      thresholdCrossings: [{ id: 'phosphine-aegl-2-60m', label: '磷烷 AEGL-2', zone: 'room', valuePpm: 2, peakObservedPpm: roomPeak, crossed: true, timeSeconds: 4, durationAboveSeconds: 12, sourceRef: 'epa-aegl-tsds', sourceLocator: 'loc' }],
      aeglWindows: [
        { level: 'AEGL-1', durationMinutes: 10, declaredDurationMinutes: null, valuePpm: null, notRecommended: true, crossed: false, peakObservedPpm: roomPeak },
        { level: 'AEGL-2', durationMinutes: 10, declaredDurationMinutes: 10, valuePpm: 4, notRecommended: false, crossed: true, peakObservedPpm: roomPeak }
      ],
      probit: { status: 'data-insufficient', code: 'PROBIT_COEFFICIENTS_REQUIRED', probability: null },
      eventTree: { ignition: 'conditional-branch', probability: null, branch: 'below-lfl', ignitionMode: 'pyrophoric', lflPpm: 18000, zonePeakPpm: roomPeak }
    },
    compliance: {
      status: 'pass',
      verificationStatus: 'candidate',
      rules: [
        { id: 'SG-R02', title: '探测阈值不得高于 25% LEL 与最低已声明毒性基准中的较小值', status: 'pass', detail: '探测阈值不得高于 2 ppm（candidate）', sourceRef: 'gb-t-50493-2019', sourceLocator: 'loc' },
        { id: 'SG-R09', title: '液化储存应走两相闪蒸释放路径', status: 'pass', detail: '液化路径已启用两相闪蒸', sourceRef: 'gb-50646-2020', sourceLocator: 'loc' }
      ]
    },
    tradeoff: {
      status: 'complete',
      schemaVersion: 'interlock-tradeoff-v2',
      assumptions: { singleDetectorFailureProbability: 0.1, singleDetectorSpuriousProbability: 0.1 },
      recommended: { voting: '1oo1', detectorLocation: 'cabinet-exhaust', tripTimeSeconds: 1, missedTrip: false, spuriousTripScore: 1, pfdScore: 1, shutdownDelayScore: 1 },
      candidates: [{ voting: '1oo1', detectorLocation: 'cabinet-exhaust', tripTimeSeconds: 1, missedTrip: false, spuriousTripScore: 1, pfdScore: 1, shutdownDelayScore: 1 }]
    },
    graph: { nodes: [], edges: [] },
    conclusions: [],
    evidenceRefs: ['ev-1'],
    limitations: ['研究级工程分析']
  }
}

function mountOptions() {
  return {
    global: {
      stubs: {
        ConcentrationChart: true,
        SpecialGasCausalGraph: true,
        SpecialGasEvidenceDrawer: true,
        ContextCopilotDrawer: true,
        SpecialGasPromoteModal: true
      }
    }
  }
}

describe('special gas workspace end-to-end UI flow', () => {
  const wrappers = []
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    resetToastStore()
    window.location.hash = ''
    api.listMaterials.mockResolvedValue({ materials: SPECIAL_GAS_MATERIALS })
    api.listEquipmentTemplates.mockResolvedValue({ equipment: SPECIAL_GAS_EQUIPMENT })
    api.listScenarios.mockResolvedValue({ scenarios: [] })
    api.listRunEvidence.mockResolvedValue({ evidence: [{ id: 'ev-1', sourceRef: 'epa-aegl-tsds', sourceLocator: 'loc' }] })
    api.listRelatedCases.mockResolvedValue({ items: [{ accidentId: '521', title: '氯气泄漏案例' }] })
  })
  afterEach(() => { while (wrappers.length) wrappers.pop().unmount() })

  function mountWorkspace() {
    const wrapper = mount(SpecialGasWorkspace, mountOptions())
    wrappers.push(wrapper)
    return wrapper
  }

  it('runs preset → analysis → uncertainty → compliance/tradeoff rescan → report export → compare → exit compare', async () => {
    api.createScenario
      .mockResolvedValueOnce({ scenario: { id: 'sc-1' } })
      .mockResolvedValueOnce({ scenario: { id: 'sc-2' } })
    api.startAnalysisRun
      .mockResolvedValueOnce({ run: { id: 'run-a', status: 'running' } })
      .mockResolvedValueOnce({ run: { id: 'run-b', status: 'running' } })
    const runA = { id: 'run-a', scenarioId: 'sc-1', status: 'complete', inputHash: 'ih-a', resultHash: 'rh-a', result: runResult({ roomPeak: 30 }) }
    const runB = { id: 'run-b', scenarioId: 'sc-2', status: 'complete', inputHash: 'ih-b', resultHash: 'rh-b', result: runResult({ roomPeak: 20 }) }
    api.getAnalysisRun.mockImplementation(async (id) => ({ run: id === 'run-b' ? runB : runA }))
    api.downloadSpecialGasReport.mockResolvedValue(new Blob(['docx']))
    api.downloadSpecialGasReportPdf.mockResolvedValue(new Blob(['pdf']))
    api.exportKnowledgePack.mockResolvedValue(new Blob(['pack']))
    api.runUncertainty.mockResolvedValue({
      uncertainty: {
        status: 'complete',
        method: 'lhs-sobol',
        iterations: 128,
        p5: 0.0012,
        p50: 0.0021,
        p95: 0.0034,
        sensitivityRanking: [{ parameter: 'diameterM', spearmanRho: 0.82 }],
        limitations: ['LHS/Sobol 研究级']
      }
    })
    api.runTradeoff.mockResolvedValue({
      tradeoff: {
        status: 'complete',
        schemaVersion: 'interlock-tradeoff-v2',
        assumptions: { singleDetectorFailureProbability: 0.1, singleDetectorSpuriousProbability: 0.1 },
        recommended: { voting: '2oo3', detectorLocation: 'room', tripTimeSeconds: 0.8, missedTrip: false, spuriousTripScore: 0.28, pfdScore: 0.28, shutdownDelayScore: 0.8 },
        candidates: [
          { voting: '1oo1', detectorLocation: 'cabinet-exhaust', tripTimeSeconds: 1, missedTrip: false, spuriousTripScore: 1, pfdScore: 1, shutdownDelayScore: 1 },
          { voting: '2oo3', detectorLocation: 'room', tripTimeSeconds: 0.8, missedTrip: false, spuriousTripScore: 0.28, pfdScore: 0.28, shutdownDelayScore: 0.8 }
        ],
        rescanCount: 1
      }
    })

    const wrapper = mountWorkspace()
    await flushPromises()
    const store = useSpecialGasWorkspaceStore()

    // 1. Apply PH3 preset through the real form and submit the scenario.
    await wrapper.get('[data-preset-id="ph3-liquefied-flash"]').trigger('click')
    await wrapper.get('form.special-gas-form').trigger('submit')
    await flushPromises()
    expect(store.step).toBe('consequence')
    expect(api.createScenario.mock.calls[0][0]).toMatchObject({ materialId: 'phosphine-v1', schemaVersion: 'special-gas-scenario-v2', storage: { phase: 'liquefied' } })
    expect(api.createScenario.mock.calls[0][0].leak.upstreamPressure.value).toBe(4.2)
    expect(store.run.id).toBe('run-a')

    // 2. Consequence step renders the consequence panel (AEGL / combustion / Probit).
    expect(wrapper.text()).toContain('后果评估')
    expect(wrapper.text()).toContain('AEGL-2')
    expect(wrapper.text()).toContain('燃爆分支')
    expect(wrapper.text()).toContain('低于可燃报警阈值')

    // 3. Run LHS/Sobol uncertainty from the UI and verify persisted state.
    await wrapper.get('[data-run-uncertainty]').trigger('click')
    await flushPromises()
    expect(api.runUncertainty).toHaveBeenCalledWith('run-a')
    expect(wrapper.text()).toContain('P50 0.0021')
    expect(store.run.result.uncertainty.method).toBe('lhs-sobol')

    // 4. Barriers step: compliance tab + tradeoff rescan.
    const stepButton = (label) => wrapper.findAll('.special-gas-step-bar button').find((button) => button.text() === label)
    await stepButton('屏障评估').trigger('click')
    await flushPromises()
    const complianceTab = wrapper.findAll('.assessment-tabs nav button').find((button) => button.text() === '合规规则')
    await complianceTab.trigger('click')
    expect(wrapper.text()).toContain('SG-R02')
    expect(wrapper.text()).toContain('SG-R09')
    await wrapper.get('.tradeoff-simulator button').trigger('click')
    await flushPromises()
    expect(api.runTradeoff).toHaveBeenCalledWith('run-a', expect.objectContaining({ votingPolicies: expect.any(Array), detectorLocations: expect.any(Array) }))
    expect(store.run.result.tradeoff.candidates).toHaveLength(2)
    expect(store.run.result.tradeoff.recommended.voting).toBe('2oo3')

    // 5. Report step: section toggles gate the export payload; knowledge pack export works.
    await stepButton('报告与证据').trigger('click')
    await flushPromises()
    await wrapper.get('#section-evidence').setValue(false)
    await flushPromises()
    await wrapper.get('[data-report-export]').trigger('click')
    await flushPromises()
    expect(api.downloadSpecialGasReport).toHaveBeenCalledWith('run-a', expect.objectContaining({ sections: expect.not.arrayContaining(['evidence']) }))
    await wrapper.get('[data-knowledge-export]').trigger('click')
    await flushPromises()
    expect(api.exportKnowledgePack).toHaveBeenCalled()

    // 6. Compare flow: clone as B, rerun, export A vs B, then exit compare.
    const cloneButton = wrapper.findAll('button').find((button) => button.text().includes('克隆为对照工况 B'))
    await cloneButton.trigger('click')
    expect(store.compareDraft).not.toBeNull()
    expect(store.baselineRun.id).toBe('run-a')
    const rerunButton = wrapper.findAll('button').find((button) => button.text() === '按当前参数重算')
    await rerunButton.trigger('click')
    await flushPromises()
    expect(store.compareRun.id).toBe('run-b')
    expect(store.baselineRun.id).toBe('run-a')
    expect(store.run.id).toBe('run-b')
    expect(wrapper.text()).toContain('工况 A 与对照工况 B')
    await wrapper.get('[data-report-export-pdf]').trigger('click')
    await flushPromises()
    expect(api.downloadSpecialGasReportPdf).toHaveBeenCalledWith('run-a', expect.objectContaining({ compareRunId: 'run-b' }))

    const exitCompareButton = wrapper.get('[data-exit-compare]')
    await exitCompareButton.trigger('click')
    await flushPromises()
    expect(store.compareDraft).toBeNull()
    expect(store.compareRun).toBeNull()
    expect(store.baselineRun.id).toBe('run-b')
    expect(store.reportRunId).toBe('run-b')
  })
})
