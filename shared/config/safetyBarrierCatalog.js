export const SAFETY_BARRIER_CATALOG = Object.freeze([
  { id: 'alarm', name: '报警系统', description: '对异常工况发出报警提示。', weight: 0.9, coveredAccidentTypes: ['dust_explosion', 'explosion', 'fire', 'leak'], protectedCauseNums: [27, 28] },
  { id: 'interlock', name: '联锁保护', description: '通过联锁限制危险工艺参数。', weight: 1.0, coveredAccidentTypes: ['explosion', 'fire', 'leak'], protectedCauseNums: [25, 26, 29, 30] },
  { id: 'ventilation', name: '通风设施', description: '降低有毒有害物质聚集风险。', weight: 0.8, coveredAccidentTypes: ['poisoning_asphyxiation', 'fire', 'leak'], protectedCauseNums: [27, 28] },
  { id: 'workPermit', name: '作业许可', description: '对特殊作业实施许可与风险确认。', weight: 0.8, coveredAccidentTypes: ['explosion', 'poisoning_asphyxiation', 'fire'], protectedCauseNums: [13, 14, 24, 25] },
  { id: 'gasDetection', name: '气体检测', description: '监测可燃和有毒气体浓度。', weight: 0.9, coveredAccidentTypes: ['explosion', 'poisoning_asphyxiation', 'fire', 'leak'], protectedCauseNums: [27, 28] },
  { id: 'emergencyShutdown', name: '紧急切断', description: '在异常时迅速切断危险源。', weight: 1.0, coveredAccidentTypes: ['explosion', 'fire', 'leak'], protectedCauseNums: [26, 27, 29, 30] },
  { id: 'fireProtection', name: '消防保护', description: '控制初起火灾并降低蔓延风险。', weight: 0.9, coveredAccidentTypes: ['dust_explosion', 'explosion', 'fire'], protectedCauseNums: [21, 23, 28] },
  { id: 'ppe', name: '个体防护', description: '为人员提供必要的个体防护。', weight: 0.6, coveredAccidentTypes: ['poisoning_asphyxiation', 'mechanical_injury', 'other'], protectedCauseNums: [16, 24, 26] },
  { id: 'emergencyResponse', name: '应急响应', description: '组织事故后的应急处置与救援。', weight: 0.8, coveredAccidentTypes: ['dust_explosion', 'explosion', 'poisoning_asphyxiation', 'fire', 'leak', 'collapse'], protectedCauseNums: [15, 21, 23] }
].map((barrier) => Object.freeze({
  ...barrier,
  coveredAccidentTypes: Object.freeze([...barrier.coveredAccidentTypes]),
  protectedCauseNums: Object.freeze([...barrier.protectedCauseNums])
})))

export function getBarrierById(id) {
  return SAFETY_BARRIER_CATALOG.find((barrier) => barrier.id === id)
}
