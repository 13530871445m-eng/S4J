/**
 * GB 18218-2018 重大危险源分级服务
 * 用于危险化学品重大危险源的辨识与分级
 */

/**
 * 重大危险源分级（GB 18218-2018）
 * 根据化学品数量与临界量比值之和 R 进行分级：
 *   R = Σ(qi / Qi)
 *   R ≥ 100       → 一级
 *   50 ≤ R < 100  → 二级
 *   10 ≤ R < 50   → 三级
 *   R < 10        → 四级
 *
 * @param {Array<{name: string, quantity: number, threshold: number}>} chemicals - 化学品列表
 * @returns {string|null} 危险源级别（'一级'|'二级'|'三级'|'四级'），无化学品时返回 null
 */
function classifyMajorHazardLevel(chemicals) {
  if (!Array.isArray(chemicals) || chemicals.length === 0) {
    return null;
  }

  let R = 0;
  for (const chem of chemicals) {
    const q = Number(chem.quantity) || 0;
    const Q = Number(chem.threshold) || 0;
    if (Q > 0) {
      R += q / Q;
    }
  }

  if (R >= 100) return '一级';
  if (R >= 50) return '二级';
  if (R >= 10) return '三级';
  return '四级';
}

/**
 * 危险源级别 → 数值分数映射
 *
 * @param {string|null} level - 危险源级别
 * @returns {number} 分数值
 */
function getHazardLevelScore(level) {
  const scoreMap = {
    '一级': 100,
    '二级': 75,
    '三级': 50,
    '四级': 25,
  };
  return scoreMap[level] ?? 0;
}

/**
 * 危险源级别 → 颜色映射
 *
 * @param {string|null} level - 危险源级别
 * @returns {string} 十六进制颜色值
 */
function getHazardLevelColor(level) {
  const colorMap = {
    '一级': '#d32f2f',
    '二级': '#f57c00',
    '三级': '#fbc02d',
    '四级': '#1976d2',
  };
  return colorMap[level] ?? '#9e9e9e';
}

/**
 * 根据事故信息推断重大危险源级别
 * 依据事故等级映射：
 *   特大事故 → 一级
 *   重大事故 → 二级
 *   较大事故 → 三级
 *   一般事故 → 四级
 *
 * @param {{事故等级?: string, level?: string}} accident - 事故对象
 * @returns {string|null} 推断的危险源级别，无法推断时返回 null
 */
function assessMajorHazardFromAccident(accident) {
  if (!accident) return null;

  const accidentLevel = accident['事故等级'] || accident.level || '';

  const mapping = {
    '特大事故': '一级',
    '重大事故': '二级',
    '较大事故': '三级',
    '一般事故': '四级',
  };

  return mapping[accidentLevel] ?? null;
}

export {
  classifyMajorHazardLevel,
  getHazardLevelScore,
  getHazardLevelColor,
  assessMajorHazardFromAccident
}
