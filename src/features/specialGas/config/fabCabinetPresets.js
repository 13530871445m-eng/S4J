import { cloneDefaultCabinetLopa } from '../../../../shared/domain/specialGas/defaultCabinetLopa.js'

const simulationSnapshot = Object.freeze({
  provider: 'simulation',
  sourceType: 'simulation',
  quality: 'synthetic',
  scenarioId: 'connection-leak',
  seed: 20260714,
  generatedAt: '2026-07-14T00:00:00.000Z',
  signals: [
    { recordedAt: '2026-07-14T00:00:00.000Z', status: 'normal', signals: { cabinetPpm: 0.4, roomPpm: 0, exhaustFlowM3h: 720 } },
    { recordedAt: '2026-07-14T00:00:10.000Z', status: 'warning', signals: { cabinetPpm: 18.5, roomPpm: 1.2, exhaustFlowM3h: 715 } }
  ]
})

function draft(overrides) {
  return {
    equipmentTemplateId: 'gas-cabinet-v1',
    leak: {
      diameter: { value: 0.8, unit: 'mm' },
      upstreamPressure: { value: 0.7, unit: 'MPa' },
      downstreamPressure: { value: 101325, unit: 'Pa' },
      temperature: { value: 25, unit: 'C' },
      dischargeCoefficient: 0.72,
      rfoDiameterM: 0.0003
    },
    environment: {
      cabinetVolume: { value: 1.2, unit: 'm3' },
      roomVolume: { value: 80, unit: 'm3' },
      exhaustFlow: { value: 720, unit: 'm3/h' }
    },
    telemetry: simulationSnapshot,
    barriers: { detectorDelaySeconds: 2, shutdownDelaySeconds: 3, tailGasRemovalEfficiency: 0.8 },
    lopa: cloneDefaultCabinetLopa(),
    ...overrides
  }
}

export const FAB_P2_PRESETS = Object.freeze([
  {
    id: 'ph3-liquefied-flash',
    label: 'PH3 液化闪蒸',
    materialId: 'phosphine-v1',
    summary: '磷烷压缩液化泄漏（25 °C 下 P_up 4.2 MPa 高于饱和蒸气压约 3.6 MPa），AEGL-1 保持 NR。',
    draft: draft({
      schemaVersion: 'special-gas-scenario-v2',
      materialId: 'phosphine-v1',
      storage: { phase: 'liquefied', fillFraction: 0.8 },
      leak: { diameter: { value: 0.6, unit: 'mm' }, upstreamPressure: { value: 4.2, unit: 'MPa' }, downstreamPressure: { value: 101325, unit: 'Pa' }, temperature: { value: 25, unit: 'C' }, dischargeCoefficient: 0.72, rfoDiameterM: 0.0003 }
    })
  },
  {
    id: 'ash3-vmb-leak',
    label: 'AsH3 VMB 泄漏',
    materialId: 'arsine-v1',
    summary: '砷烷经减压阀后 VMB 气相泄漏（0.7 MPa, 25 °C），AEGL-1 保持 NR。',
    draft: draft({
      schemaVersion: 'special-gas-scenario-v2',
      materialId: 'arsine-v1',
      equipmentTemplateId: 'vmb-v1',
      storage: { phase: 'gas', fillFraction: null },
      detectorLocations: ['vmb']
    })
  },
  {
    id: 'nh3-scrubber',
    label: 'NH3 洗涤塔工况',
    materialId: 'ammonia-v1',
    summary: '氨气尾气洗涤塔入口近常压气相泄漏（0.11 MPa, 25 °C）。',
    draft: draft({
      schemaVersion: 'special-gas-scenario-v2',
      materialId: 'ammonia-v1',
      equipmentTemplateId: 'scrubber-v1',
      storage: { phase: 'gas', fillFraction: null },
      leak: { diameter: { value: 0.8, unit: 'mm' }, upstreamPressure: { value: 0.11, unit: 'MPa' }, downstreamPressure: { value: 101325, unit: 'Pa' }, temperature: { value: 25, unit: 'C' }, dischargeCoefficient: 0.72, rfoDiameterM: 0.0003 }
    })
  }
])

export const FAB_CABINET_PRESETS = Object.freeze([
  {
    id: 'sih4-micro-leak',
    label: 'SiH4 微漏',
    materialId: 'silane-v1',
    summary: '硅烷气柜微漏，保持正常排风与联锁。',
    draft: draft({
      materialId: 'silane-v1',
      leak: {
        diameter: { value: 0.3, unit: 'mm' },
        upstreamPressure: { value: 0.7, unit: 'MPa' },
        downstreamPressure: { value: 101325, unit: 'Pa' },
        temperature: { value: 25, unit: 'C' },
        dischargeCoefficient: 0.72,
        rfoDiameterM: 0.0003
      }
    })
  },
  {
    id: 'sih4-exhaust-degraded',
    label: 'SiH4 排风退化',
    materialId: 'silane-v1',
    summary: '硅烷泄漏叠加气柜排风退化。',
    draft: draft({
      materialId: 'silane-v1',
      environment: {
        cabinetVolume: { value: 1.2, unit: 'm3' },
        roomVolume: { value: 80, unit: 'm3' },
        exhaustFlow: { value: 180, unit: 'm3/h' }
      }
    })
  },
  {
    id: 'h2-high-pressure-coil',
    label: 'H2 高压盘管',
    materialId: 'hydrogen-v1',
    summary: '氢气高压盘管临界流泄漏。',
    draft: draft({
      materialId: 'hydrogen-v1',
      leak: {
        diameter: { value: 2, unit: 'mm' },
        upstreamPressure: { value: 0.8, unit: 'MPa' },
        downstreamPressure: { value: 101325, unit: 'Pa' },
        temperature: { value: 25, unit: 'C' },
        dischargeCoefficient: 0.72,
        rfoDiameterM: 0.0003
      }
    })
  },
  {
    id: 'cl2-valve-seat-leak',
    label: 'Cl2 阀座漏',
    materialId: 'chlorine-v1',
    summary: '氯气阀座泄漏，关注房间浓度越阈。',
    draft: draft({
      materialId: 'chlorine-v1',
      leak: {
        diameter: { value: 1.2, unit: 'mm' },
        upstreamPressure: { value: 0.6, unit: 'MPa' },
        downstreamPressure: { value: 101325, unit: 'Pa' },
        temperature: { value: 25, unit: 'C' },
        dischargeCoefficient: 0.72,
        rfoDiameterM: 0.0003
      }
    })
  },
  {
    id: 'cl2-interlock-delay',
    label: 'Cl2 联锁延迟',
    materialId: 'chlorine-v1',
    summary: '氯气泄漏且切断延迟加长。',
    draft: draft({
      materialId: 'chlorine-v1',
      barriers: { detectorDelaySeconds: 2, shutdownDelaySeconds: 8, tailGasRemovalEfficiency: 0.8 }
    })
  }
])

export const FAB_CABINET_PRESET_IDS = Object.freeze(FAB_CABINET_PRESETS.map((item) => item.id))

export function findFabCabinetPreset(id) {
  return [...FAB_CABINET_PRESETS, ...FAB_P2_PRESETS].find((item) => item.id === id) || null
}

export function cloneScenarioDraft(value) {
  return structuredClone(value || FAB_CABINET_PRESETS[0].draft)
}
