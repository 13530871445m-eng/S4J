import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/services/workbenchApi.js', () => ({
  fetchTelemetryCapabilities: vi.fn(),
  fetchTelemetrySnapshot: vi.fn(),
  fetchTelemetryHistory: vi.fn(),
  fetchWarningEvents: vi.fn(),
  acknowledgeWarning: vi.fn(),
  addWarningAction: vi.fn()
}))

import {
  acknowledgeWarning,
  addWarningAction,
  fetchTelemetryCapabilities,
  fetchTelemetryHistory,
  fetchTelemetrySnapshot,
  fetchWarningEvents
} from '@/services/workbenchApi.js'

describe('workbench telemetry store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    vi.useRealTimers()
  })

  it('loads provenance-aware monitoring state and keeps online status', async () => {
    fetchTelemetryCapabilities.mockResolvedValue({ providers: [{ sourceType: 'simulation', available: true }] })
    fetchTelemetrySnapshot.mockResolvedValue({
      snapshot: { sourceType: 'simulation', quality: 'good', providerId: 'simulation-provider-v1', signals: [] },
      sourceType: 'simulation', quality: 'good', warnings: [], transitions: [], limitations: []
    })
    fetchTelemetryHistory.mockResolvedValue({ items: [] })
    fetchWarningEvents.mockResolvedValue({ events: [] })
    acknowledgeWarning.mockResolvedValue({ event: { id: 1, acknowledgedBy: 'operator-1' } })
    addWarningAction.mockResolvedValue({ action: { id: 2, actionType: 'inspection' } })

    const { useWorkbenchTelemetry } = await import('../workbenchTelemetry.js')
    const store = useWorkbenchTelemetry()
    await store.loadCapabilities()
    await store.refreshSnapshot({ sourceType: 'simulation' })
    await store.loadHistory()
    await store.loadWarnings()
    await store.acknowledge(1, '已通知现场')
    await store.recordAction(1, { type: 'inspection', note: '复核变送器' })

    expect(store.snapshot.sourceType).toBe('simulation')
    expect(store.connectionState).toBe('online')
    expect(store.capabilities.providers).toHaveLength(1)
    expect(acknowledgeWarning).toHaveBeenCalledWith(1, '已通知现场')
    expect(addWarningAction).toHaveBeenCalledWith(1, { type: 'inspection', note: '复核变送器' })
  })

  it('restarts simulation at tick zero and keeps history scoped to the selected scenario', async () => {
    fetchTelemetrySnapshot.mockResolvedValue({
      snapshot: { sourceType: 'simulation', scenarioId: 'step-change', quality: 'good', providerId: 'simulation-provider-v1', signals: [] },
      sourceType: 'simulation', quality: 'good', warnings: [], transitions: [], limitations: []
    })
    fetchTelemetryHistory.mockResolvedValue({ items: [
      { sourceType: 'simulation', scenarioId: 'step-change', timestamp: '2026-07-15T00:00:00Z' },
      { sourceType: 'simulation', scenarioId: 'normal', timestamp: '2026-07-15T00:00:01Z' }
    ] })
    fetchWarningEvents.mockResolvedValue({ events: [
      { snapshot: { sourceType: 'simulation', scenarioId: 'step-change' } },
      { snapshot: { sourceType: 'simulation', scenarioId: 'normal' } }
    ] })

    const { useWorkbenchTelemetry } = await import('../workbenchTelemetry.js')
    const store = useWorkbenchTelemetry()
    await store.selectScenario('step-change')

    expect(store.selectedScenarioId).toBe('step-change')
    expect(fetchTelemetrySnapshot).toHaveBeenCalledWith({ sourceType: 'simulation', scenarioId: 'step-change', tick: 0 }, expect.any(Object))
    expect(store.history).toEqual([{ sourceType: 'simulation', scenarioId: 'step-change', timestamp: '2026-07-15T00:00:00Z' }])
    expect(store.warnings).toEqual([{ snapshot: { sourceType: 'simulation', scenarioId: 'step-change' } }])
  })

  it('advances a selected simulation by one tick and refreshes warnings', async () => {
    fetchTelemetrySnapshot.mockImplementation(async (query) => ({
      snapshot: {
        sourceType: 'simulation',
        scenarioId: query.scenarioId,
        quality: 'good',
        timestamp: `2026-07-15T00:00:0${query.tick}.000Z`,
        signals: []
      },
      sourceType: 'simulation',
      quality: 'good',
      warnings: query.tick === 5 ? [{ id: 1, state: 'active' }] : [],
      transitions: [],
      limitations: []
    }))
    fetchTelemetryHistory.mockResolvedValue({ items: [] })
    fetchWarningEvents.mockResolvedValue({ events: [] })

    const { useWorkbenchTelemetry } = await import('../workbenchTelemetry.js')
    const store = useWorkbenchTelemetry()
    await store.selectScenario('step-change')
    await store.advanceSimulation()

    expect(fetchTelemetrySnapshot).toHaveBeenLastCalledWith(
      { sourceType: 'simulation', scenarioId: 'step-change', tick: 1 },
      expect.any(Object)
    )
    expect(store.simulationTick).toBe(1)
    expect(store.playbackState).toBe('stopped')
  })

  it('plays, pauses and resets without leaving a timer behind', async () => {
    vi.useFakeTimers()
    fetchTelemetrySnapshot.mockImplementation(async (query) => ({
      snapshot: { sourceType: 'simulation', scenarioId: query.scenarioId, quality: 'good', signals: [] },
      sourceType: 'simulation', quality: 'good', warnings: [], transitions: [], limitations: []
    }))
    fetchTelemetryHistory.mockResolvedValue({ items: [] })
    fetchWarningEvents.mockResolvedValue({ events: [] })

    const { useWorkbenchTelemetry } = await import('../workbenchTelemetry.js')
    const store = useWorkbenchTelemetry()
    await store.selectScenario('step-change')
    await store.playSimulation()
    expect(store.playbackState).toBe('playing')
    await vi.advanceTimersByTimeAsync(2100)
    store.pauseSimulation()
    const pausedTick = store.simulationTick
    expect(store.playbackState).toBe('paused')
    await vi.advanceTimersByTimeAsync(2100)
    expect(store.simulationTick).toBe(pausedTick)

    await store.resetSimulation()
    expect(store.simulationTick).toBe(0)
    expect(store.playbackState).toBe('stopped')
  })

  it('pauses playback and exposes a Chinese error when a tick fails', async () => {
    fetchTelemetrySnapshot
      .mockResolvedValueOnce({
        snapshot: { sourceType: 'simulation', scenarioId: 'step-change', quality: 'good', signals: [] },
        sourceType: 'simulation', quality: 'good', warnings: [], transitions: [], limitations: []
      })
      .mockRejectedValueOnce(new Error('仿真服务暂不可用'))
    fetchTelemetryHistory.mockResolvedValue({ items: [] })
    fetchWarningEvents.mockResolvedValue({ events: [] })

    const { useWorkbenchTelemetry } = await import('../workbenchTelemetry.js')
    const store = useWorkbenchTelemetry()
    await store.selectScenario('step-change')
    await expect(store.playSimulation()).rejects.toThrow('仿真服务暂不可用')

    expect(store.playbackState).toBe('paused')
    expect(store.simulationError).toBe('仿真服务暂不可用')
  })
})
