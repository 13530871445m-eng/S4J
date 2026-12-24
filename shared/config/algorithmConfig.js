/**
 * 算法版本运行时切换配置 (B 函数级粒度)
 * 持久化到 localStorage（仅浏览器环境）
 *
 * v1.2 修正（A2+U2）:
 *   - 新增 `lecCompetitionVisibility` 字段：竞赛材料生成时不输出 LEC 评级
 *     （LEC 保留为四色矩阵内部计算，仅从竞赛口径移除）
 *   - `loadMode()` 内聚迁移逻辑：残留的 'v1_heuristic' LEC 配置自动迁移到 'v2_standard'
 *     （原方案放 aiSettings.js，但 s4j_algo_mode key 由本文件 loadMode() 管理，避免两文件抢读写权）
 *   - LEC 判断逻辑支持显式禁用（null / 'disabled'），见 standardRiskMatrix.js#calculateCFromAccident
 */
const STORAGE_KEY = 's4j_algo_mode'
const isBrowser = typeof localStorage !== 'undefined'

export const ALGO_MODE_DEFAULT = {
  severity: 'v2_ccps',
  riskLevel: 'v2_matrix',
  lec: 'v2_standard',                  // 保留内部计算（支撑四色矩阵）
  lecCompetitionVisibility: false,     // 竞赛材料生成时不输出 LEC 评级（v1.2 新增）
  predictionRisk: 'v3_empirical_consequence',
  bnFusion: 'v2_entropy',
  bn: 'v2_pgmpy',
  similarity: 'v2_bm25',
  similaritySemantic: 'v2_sbert',
  // v1.2（A11）：SBERT 模型可切换，选型对比见 docs/research/research_similarity.md
  // 后端通过环境变量 SBERT_MODEL_NAME 读取，前端此字段仅作 UI 展示与文档同步
  similaritySemanticModel: 'paraphrase-multilingual-MiniLM-L12-v2',
  cbrPortrait: 'v2_cbr',
  missingLevel: 'v2_knn',
  counterfactual: 'v2_scm',
  cascade: 'v2_transfer',
  trend: 'v2_arima',
  abShow: true  // 是否在 UI 显示 V1/V2 双套
}

/**
 * 小样本阈值中央配置（v1.2 A7 新增）
 *
 * 原阈值散落在 gnn_train_bridge.py (<50)、bn_common.py (<200)、
 * causal_structural_learning.py (<200) 各处，UI 上"结果仅供参考"
 * 提示缺乏可比性。集中后便于 UI 统一展示与跨算法对比。
 *
 * 阈值依据：
 *   - gnn: 50  (PyTorch Geometric 经验值，<50 节点图样本无法稳定训练)
 *   - bn:  200 (pgmpy HillClimbSearch+BicScore 在 <200 样本时结构不稳定)
 *   - scm: 200 (causal-learn PC/GES 在 <200 样本时统计功效弱)
 *   - trend: 8 (ARIMA 需要至少 8 点才能做 ADF 检验+网格定阶)
 *   - lopa: 30 (LOPA 频率估计需要至少 30 个事件样本)
 *
 * Python 端镜像：server/algo_thresholds.py（保持同步）
 */
export const SMALL_SAMPLE_THRESHOLDS = Object.freeze({
  gnn: 50,
  bn: 200,
  scm: 200,
  trend: 8,
  lopa: 30
})

/**
 * 判断指定算法的样本数是否落入小样本区间
 * @param {string} algoKey 'gnn' | 'bn' | 'scm' | 'trend' | 'lopa'
 * @param {number} sampleCount
 * @returns {boolean}
 */
export function isSmallSample(algoKey, sampleCount) {
  const threshold = SMALL_SAMPLE_THRESHOLDS[algoKey]
  if (threshold == null) throw new Error(`Unknown algo key: ${algoKey}`)
  return Number(sampleCount) < threshold
}

export const ALGO_MODE = { ...ALGO_MODE_DEFAULT }

export function setMode(key, value) {
  if (!(key in ALGO_MODE_DEFAULT)) throw new Error(`Unknown algo key: ${key}`)
  ALGO_MODE[key] = value
  saveMode()
}

export function saveMode() {
  if (!isBrowser) return
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(ALGO_MODE)) } catch { /* localStorage unavailable */ }
}

export function loadMode() {
  if (!isBrowser) return
  try {
    const s = localStorage.getItem(STORAGE_KEY)
    if (!s) return
    const parsed = JSON.parse(s)

    // 迁移残留的 'v1_heuristic' LEC 配置（v1.2 新增）
    // 防止 localStorage 残留让 LEC 调用链复活（见 standardRiskMatrix.js#calculateCFromAccident）
    if (parsed.lec === 'v1_heuristic') {
      parsed.lec = 'v2_standard'
      parsed.lecCompetitionVisibility = false
    }
    // 兜底：旧版本 localStorage 无 lecCompetitionVisibility 字段，补默认值
    if (!('lecCompetitionVisibility' in parsed)) {
      parsed.lecCompetitionVisibility = false
    }

    // 仅当发生迁移/补字段时回写，避免每次启动都写盘
    const serialized = JSON.stringify(parsed)
    if (serialized !== s) {
      localStorage.setItem(STORAGE_KEY, serialized)
    }
    Object.assign(ALGO_MODE, parsed)
  } catch { /* localStorage unavailable */ }
}

export function resetMode() {
  Object.assign(ALGO_MODE, ALGO_MODE_DEFAULT)
  saveMode()
}

loadMode()
