import { describe, expect, it } from 'vitest'
import { evaluateInterlock } from '../domains/specialGas/calculators/interlockStateMachine.js'

describe('special gas interlock state machine', () => {
  it('orders detector, alarm and shutdown events by configured delay', () => {
    const result = evaluateInterlock({
      series: [{ timeSeconds: 0, cabinetPpm: 0 }, { timeSeconds: 2, cabinetPpm: 100 }, { timeSeconds: 5, cabinetPpm: 180 }],
      detector: { thresholdPpm: 90, responseDelaySeconds: 1 },
      shutdown: { delaySeconds: 2, available: true },
      ventilation: { available: true }
    })
    expect(result.status).toBe('complete')
    expect(result.triggered).toBe(true)
    expect(result.events.map((event) => event.kind)).toEqual(['leak-detected', 'alarm', 'shutdown-command', 'shutdown-complete'])
  })

  it('returns complete with triggered=false when threshold is valid but not exceeded', () => {
    const result = evaluateInterlock({
      series: [{ timeSeconds: 0, cabinetPpm: 0 }, { timeSeconds: 2, cabinetPpm: 5 }],
      detector: { thresholdPpm: 100, responseDelaySeconds: 1 },
      shutdown: { delaySeconds: 2, available: true },
      ventilation: { available: true }
    })
    expect(result.status).toBe('complete')
    expect(result.triggered).toBe(false)
    expect(result.events).toEqual([])
  })

  it('returns partial when detector is unavailable and data-insufficient when threshold is missing', () => {
    const unavailable = evaluateInterlock({
      series: [{ timeSeconds: 0, cabinetPpm: 0 }, { timeSeconds: 2, cabinetPpm: 500 }],
      detector: { thresholdPpm: 10, available: false },
      shutdown: { delaySeconds: 2, available: true }
    })
    expect(unavailable.status).toBe('partial')
    expect(unavailable.events).toEqual([])

    const missing = evaluateInterlock({
      series: [{ timeSeconds: 0, cabinetPpm: 0 }],
      detector: {}
    })
    expect(missing.status).toBe('data-insufficient')
  })
})
