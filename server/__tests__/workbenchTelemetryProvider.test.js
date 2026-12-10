import { describe, expect, it } from 'vitest'
import { createSimulationProvider } from '../services/workbench/telemetry/simulationProvider.js'
import { createRealTelemetryProvider } from '../services/workbench/telemetry/realProvider.js'

describe('workbench telemetry providers', () => {
  it('publishes a Chinese simulation scenario catalog for the selector', async () => {
    const capabilities = await createSimulationProvider({ seed: 42 }).getCapabilities()

    expect(capabilities.scenarios).toEqual(expect.arrayContaining(['normal', 'slow-degradation', 'step-change']))
    expect(capabilities.scenarioCatalog).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'normal', label: '正常工况' }),
      expect.objectContaining({ id: 'slow-degradation', label: '缓慢劣化' }),
      expect.objectContaining({ id: 'step-change', label: '工况突变' })
    ]))
    expect(capabilities.scenarioCatalog.every((item) => item.description.length > 0)).toBe(true)
  })

  it('replays exactly the same simulation snapshot for the same seed and tick', async () => {
    const left = createSimulationProvider({ seed: 20260713 })
    const right = createSimulationProvider({ seed: 20260713 })

    expect(await left.readSnapshot({ scenarioId: 'slow-degradation', tick: 4 }))
      .toEqual(await right.readSnapshot({ scenarioId: 'slow-degradation', tick: 4 }))
  })

  it('labels simulation source, scenario, time and threshold provenance', async () => {
    const provider = createSimulationProvider({ seed: 42 })
    const snapshot = await provider.readSnapshot({ scenarioId: 'normal', tick: 0 })

    expect(snapshot).toMatchObject({
      providerId: 'simulation-provider-v1',
      sourceType: 'simulation',
      scenarioId: 'normal',
      quality: 'good',
      seed: 42,
      timestamp: '2026-07-13T00:00:00.000Z'
    })
    expect(snapshot.signals.length).toBeGreaterThan(0)
    expect(snapshot.signals.every((signal) => signal.thresholdSource === 'S4J 仿真场景配置 v1')).toBe(true)
    expect(snapshot.signals.find((signal) => signal.id === 'pressure').candidateNodes)
      .toEqual(expect.arrayContaining([expect.objectContaining({ label: '设备故障', mappingMethod: 'telemetry-signal-candidate' })]))
  })

  it('represents data interruption as stale data instead of fabricated live values', async () => {
    const provider = createSimulationProvider({ seed: 42 })
    const snapshot = await provider.readSnapshot({ scenarioId: 'data-interruption', tick: 8 })

    expect(snapshot.quality).toBe('stale')
    expect(snapshot.signals).toEqual([])
  })

  it('does not silently replace an unavailable real adapter with simulation', async () => {
    const provider = createRealTelemetryProvider()
    expect(await provider.getCapabilities()).toMatchObject({ available: false, sourceType: 'real' })
    await expect(provider.readSnapshot({ deviceId: 'tank-1' })).rejects.toMatchObject({
      code: 'TELEMETRY_ADAPTER_UNAVAILABLE'
    })
  })
})
