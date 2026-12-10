import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { readFileSync } from 'node:fs'

vi.mock('@/services/scenarioAnalysisApi.js', () => ({
  fetchScenarioCatalog: vi.fn(),
  evaluateScenarioTrace: vi.fn(),
  evaluateScenarioWarning: vi.fn(),
  evaluateScenarioBarrier: vi.fn(),
  downloadScenarioReport: vi.fn()
}))

import {
  downloadScenarioReport,
  evaluateScenarioBarrier,
  evaluateScenarioTrace,
  evaluateScenarioWarning,
  fetchScenarioCatalog
} from '@/services/scenarioAnalysisApi.js'
import { useScenarioAnalysisStore } from '../scenarioAnalysis.js'

describe('scenario analysis store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('keeps draft setters request-free and evaluates only on explicit actions', async () => {
    const store = useScenarioAnalysisStore()
    evaluateScenarioTrace.mockResolvedValue({ status: 'complete' })
    evaluateScenarioBarrier.mockResolvedValue({ healthScore: 0.8 })

    store.setTraceTypes(['explosion'])
    store.answerTraceQuestion('equipment', 'yes')
    store.setWarningSnapshot({ elapsedMs: 1000, sensors: [{ sensorId: 'p1' }] })
    store.setBarrierState('alarm', 'degraded')

    expect(evaluateScenarioTrace).not.toHaveBeenCalled()
    expect(evaluateScenarioWarning).not.toHaveBeenCalled()
    expect(evaluateScenarioBarrier).not.toHaveBeenCalled()

    await store.evaluateTrace()
    await store.evaluateBarrier()

    expect(evaluateScenarioTrace).toHaveBeenCalledWith({
      observedAccidentTypes: ['explosion'],
      answers: [{ questionId: 'equipment', answer: 'yes' }]
    })
    expect(evaluateScenarioBarrier).toHaveBeenCalledWith({
      potentialAccidentType: '',
      barrierStates: { alarm: 'degraded' }
    })
  })

  it('throttles a second warning evaluation within 900 milliseconds unless forced', async () => {
    const store = useScenarioAnalysisStore()
    vi.spyOn(Date, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(1899).mockReturnValueOnce(1899)
    evaluateScenarioWarning.mockResolvedValue({ level: 'warning' })

    await store.evaluateWarning()
    await expect(store.evaluateWarning()).resolves.toEqual({ throttled: true })
    await store.evaluateWarning({ force: true })

    expect(evaluateScenarioWarning).toHaveBeenCalledTimes(2)
    vi.restoreAllMocks()
  })

  it('clears all volatile analysis state when reset is explicitly requested', async () => {
    const store = useScenarioAnalysisStore()
    fetchScenarioCatalog.mockResolvedValue({ supportedAccidentTypes: [{ id: 'explosion' }], scenarios: [], barriers: [] })
    await store.loadCatalog()
    store.setTraceTypes(['explosion'])
    store.traceResult = { status: 'complete' }
    store.warningResult = { level: 'warning' }
    store.barrierResult = { healthScore: 0.4 }
    store.error = 'error'

    store.reset()

    expect(store.catalog).toEqual({ supportedAccidentTypes: [], scenarios: [], barriers: [] })
    expect(store.traceDraft).toEqual({ observedAccidentTypes: [], answers: [] })
    expect(store.warningResult).toBeNull()
    expect(store.barrierResult).toBeNull()
    expect(store.error).toBeNull()
  })

  it('resets only warning state without erasing completed trace or barrier work', () => {
    const store = useScenarioAnalysisStore()
    store.catalog = { supportedAccidentTypes: [], scenarios: [{ id: 'warning-1' }], barriers: [] }
    store.traceResult = { status: 'complete' }
    store.warningDraft = {
      scenarioId: 'warning-1',
      context: { equipment: '反应釜', operation: '升温', potentialAccidentTypes: ['爆炸'] },
      elapsedMs: 6000,
      sensorSnapshot: [{ id: 'pressure', value: 2 }]
    }
    store.warningResult = { level: 'warning' }
    store.barrierResult = { healthScore: 72 }
    store.setMode('warning')

    store.resetWarning()

    expect(store.activeMode).toBe('warning')
    expect(store.catalog.scenarios).toHaveLength(1)
    expect(store.traceResult).toEqual({ status: 'complete' })
    expect(store.barrierResult).toEqual({ healthScore: 72 })
    expect(store.warningDraft).toEqual({
      scenarioId: '',
      context: { equipment: '', operation: '', potentialAccidentTypes: [] },
      elapsedMs: 0,
      sensorSnapshot: []
    })
    expect(store.warningResult).toBeNull()
    expect(store.hasReportContent).toBe(true)
  })

  it('enables report content only after at least one mode has a result', () => {
    const store = useScenarioAnalysisStore()
    expect(store.hasReportContent).toBe(false)
    store.warningResult = { status: 'normal' }
    expect(store.hasReportContent).toBe(true)
  })

  it('does not request a report until downloadReport is explicitly called', async () => {
    const store = useScenarioAnalysisStore()
    store.traceResult = { status: 'complete' }
    downloadScenarioReport.mockResolvedValue(undefined)

    expect(downloadScenarioReport).not.toHaveBeenCalled()
    await store.downloadReport()

    expect(downloadScenarioReport).toHaveBeenCalledWith(expect.objectContaining({ trace: store.traceResult }))
  })

  it('does not configure persistence or import legacy visData', async () => {
    const source = readFileSync(new URL('../scenarioAnalysis.js', import.meta.url), 'utf8')
    expect(source).not.toMatch(/\bpersist\s*:/)
    expect(source).not.toMatch(/from\s+['"][^'"]*visData/)
  })
})
