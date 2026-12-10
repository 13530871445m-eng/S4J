import { getModuleVersion } from './versionRegistry.js'

export const SCENARIO_ANALYSIS_CONFIG = Object.freeze({
  maxQuestions: 5,
  completeThreshold: 0.70,
  fallbackThreshold: 0.45,
  nodeDisplayThreshold: 0.50,
  fallbackNodeDisplayThreshold: 0.38,
  warningUpdateMinIntervalMs: 900,
  maxCandidateChains: 3,
  cacheMaxEntries: 100,
  cacheTtlMs: 600000,
  maxWarningEvaluations: 12,
  // v1.2（B5）：干预风险指数衰减系数 λ
  // 参考 Bowtie 分析中 IPL（独立保护层）折减系数经验值，默认 1.5
  // intervenedRisk = baseline * exp(-averageReduction * λ)
  interventionDecayLambda: 1.5,
  // v1.2（C4）：版本号统一从 VERSION_REGISTRY 取，避免与 workbench/fallback 版本号散落
  algorithmVersion: getModuleVersion('scenarioAnalysis')
})

export const ACCIDENT_TYPE_DEFINITIONS = Object.freeze([
  { id: 'dust_explosion', label: '粉尘爆炸', aliases: ['粉尘爆炸', '煤尘爆炸'] },
  { id: 'explosion', label: '爆炸', aliases: ['爆炸', '爆燃', '燃爆'] },
  { id: 'poisoning_asphyxiation', label: '中毒窒息', aliases: ['中毒窒息', '中毒', '窒息', '缺氧'] },
  { id: 'fire', label: '火灾', aliases: ['火灾', '着火'] },
  { id: 'leak', label: '泄漏', aliases: ['泄漏', '释放'] },
  { id: 'mechanical_injury', label: '机械伤害', aliases: ['机械伤害'] },
  { id: 'collapse', label: '坍塌', aliases: ['坍塌'] },
  { id: 'other', label: '其他', aliases: ['其他'] }
])
