const SIGNALS = Object.freeze([
  Object.freeze({
    id: 'temperature', name: '关键设备温度', baseline: 58, unit: '℃', threshold: 75,
    candidateNodes: [{ id: 'accimap:30', label: '高风险工艺与设备缺陷', accimapLevel: 1, mappingMethod: 'telemetry-signal-candidate', validationStatus: 'research', evidenceRefs: ['telemetry:temperature'] }]
  }),
  Object.freeze({
    id: 'pressure', name: '关键设备压力', baseline: 1.25, unit: 'MPa', threshold: 1.8,
    candidateNodes: [{ id: 'accimap:29', label: '设备故障', accimapLevel: 1, mappingMethod: 'telemetry-signal-candidate', validationStatus: 'research', evidenceRefs: ['telemetry:pressure'] }]
  }),
  Object.freeze({
    id: 'combustible-gas', name: '可燃气体浓度', baseline: 14, unit: '%LEL', threshold: 25,
    candidateNodes: [{ id: 'accimap:27', label: '物料控制失效', accimapLevel: 1, mappingMethod: 'telemetry-signal-candidate', validationStatus: 'research', evidenceRefs: ['telemetry:combustible-gas'] }]
  })
])

export const TELEMETRY_SCENARIOS = Object.freeze({
  normal: Object.freeze({ id: 'normal', label: '正常工况', description: '信号在基线附近稳定波动。', signals: SIGNALS }),
  'slow-degradation': Object.freeze({ id: 'slow-degradation', label: '缓慢劣化', description: '信号随时间逐步偏离基线。', signals: SIGNALS }),
  'step-change': Object.freeze({ id: 'step-change', label: '工况突变', description: '第 5 个时间点起出现阶跃变化。', signals: SIGNALS }),
  'sensor-fault': Object.freeze({ id: 'sensor-fault', label: '传感器故障', description: '第 3 个时间点起首个测点进入故障状态。', signals: SIGNALS }),
  'data-interruption': Object.freeze({ id: 'data-interruption', label: '数据中断', description: '第 5 个时间点起不再返回有效信号。', signals: SIGNALS })
})

export const SIMULATION_THRESHOLD_SOURCE = 'S4J 仿真场景配置 v1'
