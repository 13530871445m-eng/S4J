import { describe, expect, it } from 'vitest'
import {
  PythonServiceBusinessError,
  PythonServiceCancelledError,
  PythonServiceUnavailableError,
  SIDECAR_PROTOCOL,
  mapSidecarHttpStatus,
  parseSidecarReadyLine,
  shouldRestartSidecarOnError
} from '../../shared/runtime/sidecarContract.js'
import {
  CONCENTRATION_SPLIT_FIXTURE,
  INTERLOCK_FOUR_STAGE_FIXTURE,
  REVIEW_PACKET_FIXTURE,
  SCENARIO_P2_SLOT_FIXTURE,
  TELEMETRY_V2_FIXTURE,
  assertConcentrationSplit
} from '../../shared/domain/specialGas/fixtures/p1Contracts.js'
import { BRIDGE_API, assertReportDocxRequest } from '../../shared/domain/specialGas/bridgeContract.js'

describe('sidecar.v1 and P1 frozen contracts', () => {
  it('parses the single stdout ready line and never restarts sidecar on business errors', () => {
    expect(parseSidecarReadyLine('{"ready":true,"port":34567,"pid":4321,"protocol":"sidecar.v1"}')).toEqual({
      ready: true, port: 34567, pid: 4321, protocol: SIDECAR_PROTOCOL
    })
    expect(parseSidecarReadyLine('not-json')).toBeNull()
    expect(mapSidecarHttpStatus(400, { message: 'bad input' }).error).toBeInstanceOf(PythonServiceBusinessError)
    expect(mapSidecarHttpStatus(422, { message: 'invalid' }).error).toBeInstanceOf(PythonServiceBusinessError)
    expect(mapSidecarHttpStatus(503, { message: 'missing dep' }).error).toBeInstanceOf(PythonServiceUnavailableError)
    expect(mapSidecarHttpStatus(499, { message: 'cancelled' }).error).toBeInstanceOf(PythonServiceCancelledError)
    expect(shouldRestartSidecarOnError()).toBe(false)
  })

  it('locks concentration split, interlock stages, telemetry v2, review packet and scenario slots', () => {
    expect(assertConcentrationSplit(CONCENTRATION_SPLIT_FIXTURE.sample).exhaustedMassKg[2]).toBeCloseTo(0.0021)
    expect(INTERLOCK_FOUR_STAGE_FIXTURE.sample.events.map((item) => item.kind)).toEqual([...INTERLOCK_FOUR_STAGE_FIXTURE.stages])
    expect(TELEMETRY_V2_FIXTURE.sourceTypes).toEqual(['simulation', 'file-replay', 'external-json'])
    expect(REVIEW_PACKET_FIXTURE.requiredKeys).toContain('differences')
    expect(SCENARIO_P2_SLOT_FIXTURE.votingEnums).toEqual(['1oo1', '1oo2', '2oo2', '2oo3'])
    expect(BRIDGE_API.updateMeasure.path).toBe('/api/measures/:id')
    expect(() => assertReportDocxRequest({ runId: 'run-1', result: {} })).toThrowError(expect.objectContaining({ code: 'INVALID_REPORT_REQUEST' }))
    expect(assertReportDocxRequest({ runId: 'run-1', compareRunId: 'run-2', sections: ['hazop'] })).toMatchObject({ runId: 'run-1', compareRunId: 'run-2' })
  })
})
