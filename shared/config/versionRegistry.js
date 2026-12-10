/**
 * S4J 算法版本中央注册表（v1.2 C4 新增）
 *
 * 集中管理所有"算法版本"标识符，便于：
 *   1. UI 一致展示（meta.algorithmVersion、验证面板、导出报告）
 *   2. 跨模块比对（workbench 主流程 vs scenario-analysis vs fallback）
 *   3. 避免各文件硬编码字符串散落
 *
 * 命名约定：
 *   - 模块前缀 + 主版本.次版本.修订号（如 workbench-2.0.2）
 *   - 降级路径加 -fallback 后缀（如 workbench-fallback-0.1.0）
 *   - 子算法用 v{N}_{方法}（如 v2_ccps / v2_matrix / v2_standard）
 *
 * 与 ALGO_MODE 的关系：
 *   ALGO_MODE 控制运行时切换，VERSION_REGISTRY 提供可读标签和元数据
 */

export const VERSION_REGISTRY = Object.freeze({
  // 工作台主流程（Node.js 后端）
  workbench: {
    version: 'workbench-2.0.2',
    label: '工作台主流程',
    description: '事故列表/总览/分析 bundle/溯源/后果预测的主流程版本',
    module: 'server/services/workbench'
  },

  // 本地降级（前端无后端可用时）
  workbenchFallback: {
    version: 'local-fallback-0.1.0',
    label: '本地降级',
    description: '前端独立运行的降级路径，仅用于离线预览，不作为竞赛口径',
    module: 'src/services/fallback'
  },

  // 场景分析（what-if 干预）
  scenarioAnalysis: {
    version: 'scenario-analysis-1.0.0',
    label: '场景分析',
    description: '基于 AcciMap BN 的干预模拟与what-if分析',
    module: 'shared/config/scenarioAnalysisConfig'
  },

  // 子算法版本（与 ALGO_MODE_DEFAULT 对齐）
  // 这些是函数级粒度的算法版本，控制具体函数的实现选择
  subAlgorithms: {
    severity: {
      'v2_ccps': { label: 'CCPS 四级后果分级', standard: 'CCPS Guidelines for CPQRA (2000) + GB 18218-2018' },
      'v1_heuristic': { label: 'V1 启发式（已废弃）', standard: '内部启发式，无标准依据', deprecated: true }
    },
    riskLevel: {
      'v2_matrix': { label: 'CCPS LOPA 5×5 风险矩阵', standard: 'CCPS LOPA (2001)' },
      'v1_heuristic': { label: 'V1 启发式（已废弃）', standard: '内部启发式', deprecated: true }
    },
    lec: {
      'v2_standard': { label: 'LEC 严格表（内部）', standard: 'Kinney & Wiruth (1976) + GB 6441-2025 §4.2', internal: true },
      'v1_heuristic': { label: 'V1 自定义分层（已废弃）', standard: '内部启发式', deprecated: true, internal: true }
    },
    predictionRisk: {
      'v3_empirical_consequence': { label: '经验后果分布', standard: 'Wilson 区间估计 + 检索加权' }
    },
    bnFusion: { 'v2_entropy': { label: '熵融合', standard: 'Bayesian fusion (entropy weighting)' } },
    bn: { 'v2_pgmpy': { label: 'pgmpy 贝叶斯网络', standard: 'pgmpy (Ankan & Panda 2015)' } },
    similarity: { 'v2_bm25': { label: 'BM25', standard: 'Robertson & Zaragoza 2009' } },
    similaritySemantic: { 'v2_sbert': { label: 'SBERT 语义相似度', standard: 'Reimers & Gurevych 2019' } },
    cbrPortrait: { 'v2_cbr': { label: 'CBR 案例推理', standard: 'Aamodt & Plaza 1994' } },
    missingLevel: { 'v2_knn': { label: 'kNN 缺失层填充', standard: 'Cover & Hart 1967' } },
    counterfactual: { 'v2_scm': { label: 'SCM 反事实', standard: 'Pearl 2009 Causal Inference' } },
    cascade: { 'v2_transfer': { label: '转移概率矩阵', standard: 'AcciMap 层级 cascade' } },
    trend: { 'v2_arima': { label: 'ARIMA 时序', standard: 'Box & Jenkins 1970' } }
  }
})

/**
 * 获取模块版本号
 * @param {string} moduleKey 'workbench' | 'workbenchFallback' | 'scenarioAnalysis'
 * @returns {string}
 */
export function getModuleVersion(moduleKey) {
  return VERSION_REGISTRY[moduleKey]?.version || 'unknown'
}

/**
 * 获取子算法标签
 * @param {string} algoKey 子算法键（如 'severity'）
 * @param {string} versionValue 版本值（如 'v2_ccps'）
 * @returns {{label:string,standard?:string,deprecated?:boolean,internal?:boolean}|null}
 */
export function getSubAlgorithmMeta(algoKey, versionValue) {
  return VERSION_REGISTRY.subAlgorithms[algoKey]?.[versionValue] || null
}

/**
 * 列出所有模块版本（用于诊断面板/导出报告）
 * @returns {Array<{key:string,version:string,label:string,description:string}>}
 */
export function listModuleVersions() {
  return ['workbench', 'workbenchFallback', 'scenarioAnalysis'].map((key) => ({
    key,
    version: VERSION_REGISTRY[key].version,
    label: VERSION_REGISTRY[key].label,
    description: VERSION_REGISTRY[key].description
  }))
}
