export const SPECIAL_GAS_BARRIERS = Object.freeze([
  { id: 'detector-v1', name: '气体探测器', kind: 'detection', references: ['gb-t-50493-2019', 'iec-61511'] },
  { id: 'shutdown-v1', name: '自动切断', kind: 'shutdown', references: ['gb-50646-2020', 'iec-61511', 'isa-84'] },
  { id: 'exhaust-v1', name: '局部排风', kind: 'ventilation', references: ['gb-50646-2020', 'semi-s2'] }
])
