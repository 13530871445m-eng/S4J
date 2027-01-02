import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useSpecialGasWorkspaceStore, mergeTradeoff } from '../specialGasWorkspace.js'
import * as api from '../../services/specialGasApi.js'

vi.mock('../../services/specialGasApi.js', () => ({
  listMaterials: vi.fn(),
  listEquipmentTemplates: vi.fn(),
  listScenarios: vi.fn(),
  validateTelemetryReplay: vi.fn(),
  createScenario: vi.fn(),
  startAnalysisRun: vi.fn(),
  getAnalysisRun: vi.fn(),
  listRunEvidence: vi.fn(),
  listRelatedCases: vi.fn(async () => ({ items: [] })),
  downloadSpecialGasReport: vi.fn(),
  downloadSpecialGasReportPdf: vi.fn()
}))

describe('special gas workspace store', () => {
  beforeEach(() => { setActivePinia(createPinia()); vi.resetAllMocks(); api.listRelatedCases.mockResolvedValue({ items: [] }) })

  it('ignores stale polling responses after a new run starts', async () => {
    const store = useSpecialGasWorkspaceStore()
    api.startAnalysisRun.mockResolvedValueOnce({ run: { id: 'run-1', status: 'running' } }).mockResolvedValueOnce({ run: { id: 'run-2', status: 'running' } })
    api.getAnalysisRun.mockResolvedValueOnce({ run: { id: 'run-1', status: 'complete' } }).mockResolvedValueOnce({ run: { id: 'run-2', status: 'complete' } })
    const first = store.runAnalysis('scenario-1')
    const second = store.runAnalysis('scenario-2')
    await Promise.allSettled([first, second])
    expect(store.run.id).toBe('run-2')
  })

  it('validates replay samples and exposes report export completion state', async () => {
    const store = useSpecialGasWorkspaceStore()
    api.validateTelemetryReplay.mockResolvedValueOnce({ replay: { sourceType: 'file-replay', provenanceStatus: 'unverified' } })
    api.downloadSpecialGasReport.mockResolvedValueOnce(new Blob(['docx']))
    const replay = await store.validateTelemetryReplay([{ recordedAt: '2026-07-15T00:00:00Z', signals: { ppm: 1 } }])
    expect(replay.sourceType).toBe('file-replay')
    expect(store.telemetryStatus).toBe('valid')
    store.run = { id: 'run-1' }
    await store.downloadReport()
    expect(api.downloadSpecialGasReport).toHaveBeenCalledWith('run-1', { compareRunId: undefined })
    expect(store.reportStatus).toBe('exported')
  })

  it('reloads scenarios before restoring a run draft created in this session', async () => {
    const store = useSpecialGasWorkspaceStore()
    api.createScenario.mockResolvedValue({ scenario: { id: 'sc-new', input: { original: { materialId: 'ammonia-v1' } } } })
    api.getAnalysisRun.mockResolvedValue({ run: { id: 'run-new', scenarioId: 'sc-new', status: 'complete' } })
    api.listScenarios.mockResolvedValue({ scenarios: [{ id: 'sc-new', input: { original: { materialId: 'ammonia-v1' } } }] })
    store.setDraft({ materialId: 'ammonia-v1' })
    await store.saveScenario()
    expect(store.catalog.scenarios.some((item) => item.id === 'sc-new')).toBe(true)
    store.catalog = { ...store.catalog, scenarios: [] }
    await store.loadExistingRun('run-new')
    expect(api.listScenarios).toHaveBeenCalled()
    expect(store.draft.materialId).toBe('ammonia-v1')
  })

  it('clones a reactive draft into compare case B without structuredClone', () => {
    const store = useSpecialGasWorkspaceStore()
    store.setDraft({ leak: { diameter: { value: 0.3 } }, environment: { exhaustFlow: { value: 720 } } })
    store.run = { id: 'run-a', status: 'complete' }
    store.cloneAsCompare()
    expect(store.baselineDraft.leak.diameter.value).toBe(0.3)
    expect(store.compareDraft.environment.exhaustFlow.value).toBe(720)
    store.applyQuickTweak('environment.exhaustFlow.value', 180)
    expect(store.draft.environment.exhaustFlow.value).toBe(180)
    expect(store.baselineDraft.environment.exhaustFlow.value).toBe(720)
  })

  it('exports baseline A with compare B and forwards section selection', async () => {
    const store = useSpecialGasWorkspaceStore()
    api.downloadSpecialGasReport.mockResolvedValueOnce(new Blob(['docx']))
    store.run = { id: 'run-b', status: 'complete' }
    store.baselineRun = { id: 'run-a', status: 'complete' }
    store.compareRun = { id: 'run-b', status: 'complete' }
    await store.downloadReport()
    expect(api.downloadSpecialGasReport).toHaveBeenCalledWith('run-a', { compareRunId: 'run-b' })
    await store.downloadReport(undefined, 'docx', ['scenario', 'consequence', 'compare'])
    expect(api.downloadSpecialGasReport).toHaveBeenLastCalledWith('run-a', { compareRunId: 'run-b', sections: ['scenario', 'consequence', 'compare'] })
    await store.downloadReport(undefined, 'docx', ['scenario', 'consequence'])
    expect(api.downloadSpecialGasReport).toHaveBeenLastCalledWith('run-a', { compareRunId: undefined, sections: ['scenario', 'consequence'] })
  })

  it('exits compare mode and promotes the latest compare run to baseline', () => {
    const store = useSpecialGasWorkspaceStore()
    store.setDraft({ materialId: 'ammonia-v1' })
    store.run = { id: 'run-a', status: 'complete', result: { release: {} } }
    store.cloneAsCompare()
    store.run = { id: 'run-b', status: 'complete', result: { release: {} } }
    store.compareRun = store.run
    expect(store.reportRunId).toBe('run-a')
    store.exitCompare()
    expect(store.compareDraft).toBeNull()
    expect(store.compareRun).toBeNull()
    expect(store.baselineRun.id).toBe('run-b')
    expect(store.reportRunId).toBe('run-b')
  })

  it('keeps the successful baseline when exiting compare after a failed compare run', () => {
    const store = useSpecialGasWorkspaceStore()
    store.setDraft({ materialId: 'ammonia-v1' })
    store.run = { id: 'run-a', status: 'complete', result: { release: {} } }
    store.cloneAsCompare()
    store.run = { id: 'run-b', status: 'failed' }
    store.compareRun = store.run
    store.exitCompare()
    expect(store.baselineRun.id).toBe('run-a')
    expect(store.run.id).toBe('run-a')
    expect(store.reportRunId).toBe('run-a')
  })

  it('clears compare state when loading another existing run', async () => {
    const store = useSpecialGasWorkspaceStore()
    store.compareDraft = { materialId: 'x' }
    store.compareRun = { id: 'run-b' }
    api.getAnalysisRun.mockResolvedValueOnce({ run: { id: 'run-z', status: 'complete' } })
    await store.loadExistingRun('run-z')
    expect(store.compareDraft).toBeNull()
    expect(store.compareRun).toBeNull()
    expect(store.baselineRun.id).toBe('run-z')
  })

  it('merges tradeoff rescans without losing existing candidates', () => {
    const previous = {
      candidates: [
        { voting: '1oo1', detectorLocation: 'room', tripTimeSeconds: null },
        { voting: '1oo2', detectorLocation: 'room', tripTimeSeconds: 2 }
      ],
      recommended: { voting: '1oo2', detectorLocation: 'room', tripTimeSeconds: 2 }
    }
    const incoming = {
      candidates: [{ voting: '1oo2', detectorLocation: 'room', tripTimeSeconds: 1.5 }],
      recommended: { voting: '1oo2', detectorLocation: 'room', tripTimeSeconds: 1.5 }
    }
    const merged = mergeTradeoff(previous, incoming)
    expect(merged.candidates).toHaveLength(2)
    expect(merged.candidates.find((item) => item.voting === '1oo2').tripTimeSeconds).toBe(1.5)
    expect(merged.recommended.voting).toBe('1oo2')
    expect(merged.recommended.tripTimeSeconds).toBe(1.5)
    expect(merged.rescanCount).toBe(1)
  })

  it('re-ranks merged tradeoff candidates so an improved rescan becomes the recommendation', () => {
    const previous = {
      candidates: [
        { voting: '1oo1', detectorLocation: 'cabinet-exhaust', tripTimeSeconds: 2, missedTrip: false, spuriousTripScore: 1, pfdScore: 1 },
        { voting: '2oo3', detectorLocation: 'room', tripTimeSeconds: 9, missedTrip: false, spuriousTripScore: 0.28, pfdScore: 0.28 }
      ],
      recommended: { voting: '1oo1', detectorLocation: 'cabinet-exhaust', tripTimeSeconds: 2, missedTrip: false, spuriousTripScore: 1, pfdScore: 1 }
    }
    const incoming = {
      candidates: [{ voting: '2oo3', detectorLocation: 'room', tripTimeSeconds: 1, missedTrip: false, spuriousTripScore: 0.28, pfdScore: 0.28 }],
      recommended: { voting: '2oo3', detectorLocation: 'room', tripTimeSeconds: 1, missedTrip: false, spuriousTripScore: 0.28, pfdScore: 0.28 }
    }
    const merged = mergeTradeoff(previous, incoming)
    expect(merged.recommended.voting).toBe('2oo3')
    expect(merged.recommended.detectorLocation).toBe('room')
    expect(merged.recommended.tripTimeSeconds).toBe(1)
  })
})
