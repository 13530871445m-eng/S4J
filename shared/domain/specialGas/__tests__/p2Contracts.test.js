import { describe, expect, it } from 'vitest'
import { normalizeScenarioInput } from '../schemas/scenario.js'
import { SPECIAL_GAS_MATERIALS } from '../materialCatalog.js'
import { SPECIAL_GAS_EQUIPMENT } from '../equipmentCatalog.js'
import { SPECIAL_GAS_COMPLIANCE_RULES, evaluateComplianceRules } from '../complianceRules.js'
import { withCabinetLopaCommonCause } from '../defaultCabinetLopa.js'

const base = {
  materialId: 'hydrogen-v1',
  equipmentTemplateId: 'gas-cabinet-v1',
  leak: { diameter: { value: 2, unit: 'mm' }, upstreamPressure: { value: 0.8, unit: 'MPa' }, downstreamPressure: { value: 101325, unit: 'Pa' }, temperature: { value: 25, unit: 'C' }, dischargeCoefficient: 0.72 },
  environment: { cabinetVolume: { value: 1.2, unit: 'm3' }, roomVolume: { value: 80, unit: 'm3' }, exhaustFlow: { value: 720, unit: 'm3/h' } },
  barriers: { detectorDelaySeconds: 2, shutdownDelaySeconds: 3, tailGasRemovalEfficiency: 0.8 }
}

describe('P2 special gas contracts', () => {
  it('keeps v1 payloads backward compatible and publishes v2 slots', () => {
    expect(normalizeScenarioInput(base).schemaVersion).toBe('special-gas-scenario-v1')
    const v2 = normalizeScenarioInput({
      ...base,
      schemaVersion: 'special-gas-scenario-v2',
      materialId: 'phosphine-v1',
      facilityControls: { exhaustAvailable: true },
      interlockPolicy: { voting: '2oo3', detectorCount: 3 },
      detectorLocations: ['cabinet-exhaust', 'room']
    })
    expect(v2.schemaVersion).toBe('special-gas-scenario-v2')
    expect(v2.storage.phase).toBe('liquefied')
    expect(v2.interlockPolicy.voting).toBe('2oo3')
    expect(v2.detectorLocations).toEqual(['cabinet-exhaust', 'room'])
  })

  it('registers PH3 AsH3 NH3 with AEGL-1 NR on phosphine and arsine', () => {
    const phosphine = SPECIAL_GAS_MATERIALS.find((item) => item.id === 'phosphine-v1')
    const arsine = SPECIAL_GAS_MATERIALS.find((item) => item.id === 'arsine-v1')
    const ammonia = SPECIAL_GAS_MATERIALS.find((item) => item.id === 'ammonia-v1')
    expect(phosphine.properties.exposure.aegl1).toBe('NR')
    expect(arsine.properties.exposure.aegl1).toBe('NR')
    expect(phosphine.properties.thresholdReferences.find((item) => item.id === 'phosphine-aegl-1').notRecommended).toBe(true)
    expect(ammonia.properties.aeglTables.aegl1[60]).toBe(30)
    expect(SPECIAL_GAS_EQUIPMENT.map((item) => item.id)).toEqual(expect.arrayContaining(['vmb-v1', 'scrubber-v1']))
  })

  it('encodes SG-R01 through SG-R10 and keeps candidate status', () => {
    expect(SPECIAL_GAS_COMPLIANCE_RULES.map((item) => item.id)).toEqual(['SG-R01', 'SG-R02', 'SG-R03', 'SG-R04', 'SG-R05', 'SG-R06', 'SG-R07', 'SG-R08', 'SG-R09', 'SG-R10'])
    const material = SPECIAL_GAS_MATERIALS.find((item) => item.id === 'phosphine-v1')
    const result = evaluateComplianceRules({
      scenario: { ...normalizeScenarioInput({ ...base, schemaVersion: 'special-gas-scenario-v2', materialId: 'phosphine-v1', leak: { ...base.leak, rfoDiameterM: 0.0003 } }), original: { ...base, leak: { ...base.leak, rfoDiameterM: 0.0003 }, interlockPolicy: { voting: '1oo1', detectorCount: 1 } } },
      material,
      equipment: SPECIAL_GAS_EQUIPMENT[0],
      release: { mode: 'two-phase' }
    })
    expect(result.verificationStatus).toBe('candidate')
    expect(result.rules).toHaveLength(10)
    expect(result.rules.find((item) => item.id === 'SG-R08').status).toBe('pass')
  })

  it('converts SG-R04 pressure to SI and fails liquefied steady release for SG-R09', () => {
    const hydrogen = SPECIAL_GAS_MATERIALS.find((item) => item.id === 'hydrogen-v1')
    const highKpa = evaluateComplianceRules({
      scenario: { original: { ...base, leak: { ...base.leak, upstreamPressure: { value: 600, unit: 'kPa' } } } },
      material: hydrogen,
      equipment: SPECIAL_GAS_EQUIPMENT[0],
      release: { mode: 'steady' }
    })
    const lowKpa = evaluateComplianceRules({
      scenario: { original: { ...base, leak: { ...base.leak, upstreamPressure: { value: 400, unit: 'kPa' } } } },
      material: hydrogen,
      equipment: SPECIAL_GAS_EQUIPMENT[0],
      release: { mode: 'steady' }
    })
    expect(highKpa.rules.find((item) => item.id === 'SG-R04').status).toBe('fail')
    expect(lowKpa.rules.find((item) => item.id === 'SG-R04').status).toBe('pass')

    const phosphine = SPECIAL_GAS_MATERIALS.find((item) => item.id === 'phosphine-v1')
    const liquefiedSteady = evaluateComplianceRules({
      scenario: { ...normalizeScenarioInput({ ...base, schemaVersion: 'special-gas-scenario-v2', materialId: 'phosphine-v1' }), original: { ...base, materialId: 'phosphine-v1' } },
      material: phosphine,
      equipment: SPECIAL_GAS_EQUIPMENT[0],
      release: { mode: 'steady' }
    })
    expect(liquefiedSteady.rules.find((item) => item.id === 'SG-R09').status).toBe('fail')
  })

  it('SG-R02 uses the lower of toxic limit and 25% LEL instead of letting LEL mask toxicity', () => {
    const ruleStatus = (materialId, thresholdPpm) => {
      const material = SPECIAL_GAS_MATERIALS.find((item) => item.id === materialId)
      const result = evaluateComplianceRules({
        scenario: { original: { ...base, materialId, interlock: { detector: { thresholdPpm } } } },
        material,
        equipment: SPECIAL_GAS_EQUIPMENT[0],
        release: { mode: 'steady' }
      })
      return result.rules.find((item) => item.id === 'SG-R02').status
    }
    expect(ruleStatus('ammonia-v1', 1000)).toBe('fail')
    expect(ruleStatus('ammonia-v1', 30)).toBe('pass')
    expect(ruleStatus('silane-v1', 500)).toBe('fail')
    expect(ruleStatus('silane-v1', 5)).toBe('pass')
    expect(ruleStatus('phosphine-v1', 2.5)).toBe('fail')
    expect(ruleStatus('phosphine-v1', 2.0)).toBe('pass')
    expect(ruleStatus('hydrogen-v1', 10000)).toBe('pass')
    expect(ruleStatus('hydrogen-v1', 12000)).toBe('fail')
  })

  it('SG-R07 checks scenario detector and shutdown availability for VMB', () => {
    const material = SPECIAL_GAS_MATERIALS.find((item) => item.id === 'arsine-v1')
    const vmb = SPECIAL_GAS_EQUIPMENT.find((item) => item.id === 'vmb-v1')
    const withInterlock = (interlock) => evaluateComplianceRules({
      scenario: { original: { ...base, materialId: 'arsine-v1', interlock }, storage: { phase: 'gas' } },
      material,
      equipment: vmb,
      release: { mode: 'steady' }
    }).rules.find((item) => item.id === 'SG-R07').status
    expect(withInterlock({})).toBe('pass')
    expect(withInterlock({ detector: { available: false } })).toBe('fail')
    expect(withInterlock({ shutdown: { available: false } })).toBe('fail')
    const noBarrier = evaluateComplianceRules({
      scenario: { original: { ...base, materialId: 'arsine-v1' } },
      material,
      equipment: { ...vmb, barrierIds: ['detector-v1'] },
      release: { mode: 'steady' }
    }).rules.find((item) => item.id === 'SG-R07').status
    expect(noBarrier).toBe('fail')
  })

  it('SG-R10 fails duplicate independent groups even when two distinct groups exist', () => {
    const material = SPECIAL_GAS_MATERIALS.find((item) => item.id === 'hydrogen-v1')
    const withLopa = (lopa) => evaluateComplianceRules({
      scenario: { original: { ...base, lopa } },
      material,
      equipment: SPECIAL_GAS_EQUIPMENT[0],
      release: { mode: 'steady' }
    }).rules.find((item) => item.id === 'SG-R10').status
    expect(withLopa({ ipls: [{ independentGroup: 'gds' }, { independentGroup: 'esd' }, { independentGroup: 'lev' }] })).toBe('pass')
    expect(withLopa({ ipls: [{ independentGroup: 'gds' }, { independentGroup: 'gds' }, { independentGroup: 'lev' }] })).toBe('fail')
    expect(withLopa({ ipls: [{ independentGroup: 'gds' }, { independentGroup: '' }] })).toBe('fail')
    expect(withLopa({ ipls: [{ id: 'unnamed-layer', pfd: 0.1 }] })).toBe('fail')
    expect(withLopa({ commonCause: true, ipls: [{ independentGroup: 'gds' }, { independentGroup: 'gds' }] })).toBe('pass')
    const sharedLopa = withCabinetLopaCommonCause({
      initiatingFrequencyPerYear: 0.1,
      modifiers: [1],
      ipls: [
        { id: 'detector-v1', pfd: 0.1, independentGroup: 'gds' },
        { id: 'shutdown-v1', pfd: 0.1, independentGroup: 'esd' },
        { id: 'exhaust-v1', pfd: 0.1, independentGroup: 'lev' }
      ]
    }, true)
    expect(sharedLopa.commonCause).toBe(true)
    expect(withLopa(sharedLopa)).toBe('pass')
  })

  it('SG-R09 passes gas-phase storage while rejecting undeclared liquefied steady release', () => {
    const ammonia = SPECIAL_GAS_MATERIALS.find((item) => item.id === 'ammonia-v1')
    const gasPhase = evaluateComplianceRules({
      scenario: { ...normalizeScenarioInput({ ...base, schemaVersion: 'special-gas-scenario-v2', materialId: 'ammonia-v1', storage: { phase: 'gas' }, leak: { ...base.leak, upstreamPressure: { value: 0.11, unit: 'MPa' } } }), original: { ...base, materialId: 'ammonia-v1' } },
      material: ammonia,
      equipment: SPECIAL_GAS_EQUIPMENT[0],
      release: { mode: 'steady' }
    })
    expect(gasPhase.rules.find((item) => item.id === 'SG-R09').status).toBe('pass')
    const liquefied = evaluateComplianceRules({
      scenario: { ...normalizeScenarioInput({ ...base, schemaVersion: 'special-gas-scenario-v2', materialId: 'ammonia-v1', storage: { phase: 'liquefied' } }), original: { ...base, materialId: 'ammonia-v1' } },
      material: ammonia,
      equipment: SPECIAL_GAS_EQUIPMENT[0],
      release: { mode: 'steady' }
    })
    expect(liquefied.rules.find((item) => item.id === 'SG-R09').status).toBe('fail')
  })
})
