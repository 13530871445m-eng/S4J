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
    expect(result.events.map((event) => event.kind)).toEqual(['leak-detected', 'alarm', 'shutdown-command', 'shutdown-complete'])
  })
})
