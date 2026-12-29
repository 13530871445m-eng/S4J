import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useSpecialGasWorkspaceStore } from '../specialGasWorkspace.js'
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
  downloadSpecialGasReport: vi.fn()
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
})
