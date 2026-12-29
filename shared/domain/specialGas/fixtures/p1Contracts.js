export const CONCENTRATION_SPLIT_FIXTURE = Object.freeze({
  schemaVersion: 'concentration-split-v1',
  requiredFields: Object.freeze([
    'levExhaustedMassKg',
    'roomExhaustedMassKg',
    'scrubbedMassKg',
    'stackReleaseMassKg',
    'shutdownTimeSeconds',
    'exhaustedMassKg'
  ]),
  sample: Object.freeze({
    timeSeconds: [0, 1, 2],
    cabinetPpm: [0, 12.5, 8.1],
    roomPpm: [0, 0.4, 0.9],
    releasedMassKg: [0, 0.002, 0.003],
    levExhaustedMassKg: [0, 0.0011, 0.0016],
    roomExhaustedMassKg: [0, 0.0002, 0.0005],
    exhaustedMassKg: [0, 0.0013, 0.0021],
    scrubbedMassKg: [0, 0.0008, 0.0012],
    stackReleaseMassKg: [0, 0.0003, 0.0004],
    shutdownTimeSeconds: 2,
    inventoryMassKg: [0, 0.0007, 0.0009],
    massBalanceResidualKg: [0, 0, 0]
  })
})

export const INTERLOCK_FOUR_STAGE_FIXTURE = Object.freeze({
  schemaVersion: 'interlock-four-stage-v1',
  stages: Object.freeze(['leak-detected', 'alarm', 'shutdown-command', 'shutdown-complete']),
  sample: Object.freeze({
    status: 'complete',
    triggered: true,
    thresholdPpm: 5,
    events: Object.freeze([
      Object.freeze({ kind: 'leak-detected', timeSeconds: 4, source: 'detector' }),
      Object.freeze({ kind: 'alarm', timeSeconds: 6, source: 'detector' }),
      Object.freeze({ kind: 'shutdown-command', timeSeconds: 9, source: 'shutdown' }),
      Object.freeze({ kind: 'shutdown-complete', timeSeconds: 12, source: 'shutdown' })
    ])
  })
})

export const TELEMETRY_V2_FIXTURE = Object.freeze({
  schemaVersion: 'telemetry.v2',
  sourceTypes: Object.freeze(['simulation', 'file-replay', 'external-json']),
  sample: Object.freeze({
    sourceType: 'file-replay',
    provenanceStatus: 'unverified',
    samples: Object.freeze([
      Object.freeze({ recordedAt: '2026-07-14T00:00:00.000Z', signals: Object.freeze({ hydrogenPpm: 10 }) })
    ])
  })
})

export const REVIEW_PACKET_FIXTURE = Object.freeze({
  schemaVersion: 'review-packet-v1',
  forbiddenKeys: Object.freeze(['reference_json', 'reference', 'algorithmOutput', 'result']),
  requiredKeys: Object.freeze(['caseId', 'materialId', 'scenario', 'reviewStatus', 'roundA', 'roundB', 'differences'])
})

export const SCENARIO_P2_SLOT_FIXTURE = Object.freeze({
  schemaVersion: 'special-gas-scenario-v1',
  optionalSlots: Object.freeze(['facilityControls', 'interlockPolicy']),
  votingEnums: Object.freeze(['1oo1', '1oo2', '2oo2', '2oo3']),
  sample: Object.freeze({
    facilityControls: Object.freeze({ exhaustAvailable: true }),
    interlockPolicy: Object.freeze({ voting: '1oo2', detectorCount: 2 })
  })
})

export function assertConcentrationSplit(payload) {
  for (const field of CONCENTRATION_SPLIT_FIXTURE.requiredFields) {
    if (!(field in (payload || {}))) {
      const error = new Error(`浓度结果缺少分流字段 ${field}`)
      error.code = 'CONCENTRATION_SPLIT_INCOMPLETE'
      throw error
    }
  }
  const exhausted = payload.exhaustedMassKg
  const lev = payload.levExhaustedMassKg
  const room = payload.roomExhaustedMassKg
  if (Array.isArray(exhausted) && Array.isArray(lev) && Array.isArray(room)) {
    if (exhausted.length !== lev.length || exhausted.length !== room.length) {
      const error = new Error('分流质量序列长度不一致')
      error.code = 'CONCENTRATION_SPLIT_INCOMPLETE'
      throw error
    }
    for (let index = 0; index < exhausted.length; index += 1) {
      const sum = Number(lev[index]) + Number(room[index])
      if (Math.abs(sum - Number(exhausted[index])) > 1e-12) {
        const error = new Error('exhaustedMassKg 必须等于 levExhaustedMassKg + roomExhaustedMassKg')
        error.code = 'CONCENTRATION_SPLIT_INCOMPLETE'
        throw error
      }
    }
  }
  return payload
}
