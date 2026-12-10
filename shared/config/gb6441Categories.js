/**
 * GB 6441-2025《生产安全事故分类》27 类基本事故类型 + WSA 编码
 * 标准: GB 6441-2025（2025-07-XX 发布，代替 GB/T 6441-1986）
 * 编码规则（GB 6441-2025 第 5 章）:
 *   - 前三位 WSA = 生产安全事故
 *   - 第四位 1 = 按基本事故类型分类（2 = 按伤害程度，3 = 按行业）
 *   - 后四位：序号 1-26 → 0001-0026；序号 27"其他" → 0099（非 0027）
 *
 * 事故等级（国务院令第493号第三条）仍现行有效，保留 ACCIDENT_GRADES。
 *
 * 已核对原文: bioazhun/GB+6441-2025(1).pdf 第 5/8/9/10 页
 */

export const GB6441_CATEGORIES_2025 = [
  { code: 'WSA10001', num: 1,  label: '物体打击',           keywords: ['物体打击', '打击'],           category: 'basic', gbVersion: '2025' },
  { code: 'WSA10002', num: 2,  label: '厂(场)内车辆致害',   keywords: ['厂内车辆', '场内车辆', '厂(场)内'], category: 'basic', gbVersion: '2025' },
  { code: 'WSA10003', num: 3,  label: '道路(轨道)车辆致害', keywords: ['道路车辆', '轨道车辆', '道路交通'], category: 'basic', gbVersion: '2025' },
  { code: 'WSA10004', num: 4,  label: '机械致害',           keywords: ['机械', '绞伤', '夹伤'],         category: 'basic', gbVersion: '2025' },
  { code: 'WSA10005', num: 5,  label: '起重致害',           keywords: ['起重', '吊装'],                 category: 'basic', gbVersion: '2025' },
  { code: 'WSA10006', num: 6,  label: '触电',               keywords: ['触电', '电击'],                 category: 'basic', gbVersion: '2025' },
  { code: 'WSA10007', num: 7,  label: '淹溺',               keywords: ['淹溺', '溺水'],                 category: 'basic', gbVersion: '2025' },
  { code: 'WSA10008', num: 8,  label: '灼烫',               keywords: ['灼烫', '烫伤', '烧伤'],         category: 'basic', gbVersion: '2025' },
  { code: 'WSA10009', num: 9,  label: '火灾',               keywords: ['火灾', '起火'],                 category: 'basic', gbVersion: '2025' },
  { code: 'WSA10010', num: 10, label: '高处坠落',           keywords: ['高处坠落', '高空坠落', '坠落'], category: 'basic', gbVersion: '2025' },
  { code: 'WSA10011', num: 11, label: '跌落',               keywords: ['跌落', '跌倒'],                 category: 'basic', gbVersion: '2025', isNew: true },
  { code: 'WSA10012', num: 12, label: '坍塌',               keywords: ['坍塌', '倒塌', '冒顶', '片帮'], category: 'basic', gbVersion: '2025' },
  { code: 'WSA10013', num: 13, label: '水害',               keywords: ['水害', '透水', '涌水'],         category: 'basic', gbVersion: '2025', isNew: true },
  { code: 'WSA10014', num: 14, label: '容器爆炸',           keywords: ['容器爆炸', '压力容器', '锅炉爆炸'], category: 'basic', gbVersion: '2025' },
  { code: 'WSA10015', num: 15, label: '管道爆炸',           keywords: ['管道爆炸'],                     category: 'basic', gbVersion: '2025', isNew: true },
  { code: 'WSA10016', num: 16, label: '可燃气体爆炸',       keywords: ['可燃气体爆炸', '瓦斯爆炸', '瓦斯'], category: 'basic', gbVersion: '2025', isNew: true },
  { code: 'WSA10017', num: 17, label: '可燃液体蒸气爆炸',   keywords: ['可燃液体蒸气爆炸', '蒸气爆炸'], category: 'basic', gbVersion: '2025', isNew: true },
  { code: 'WSA10018', num: 18, label: '粉尘爆炸',           keywords: ['粉尘爆炸'],                     category: 'basic', gbVersion: '2025', isNew: true },
  { code: 'WSA10019', num: 19, label: '民用爆炸物品爆炸',   keywords: ['民用爆炸物品', '放炮', '爆破', '火药爆炸'], category: 'basic', gbVersion: '2025', isNew: true },
  { code: 'WSA10020', num: 20, label: '烟花爆竹爆炸',       keywords: ['烟花爆竹', '烟花', '爆竹'],     category: 'basic', gbVersion: '2025', isNew: true },
  { code: 'WSA10021', num: 21, label: '其他可燃固体爆炸',   keywords: ['可燃固体爆炸'],                 category: 'basic', gbVersion: '2025', isNew: true },
  { code: 'WSA10022', num: 22, label: '高温熔融物爆炸',     keywords: ['高温熔融', '熔融物爆炸'],       category: 'basic', gbVersion: '2025', isNew: true },
  { code: 'WSA10023', num: 23, label: '中毒',               keywords: ['中毒', '瓦斯中毒'],             category: 'basic', gbVersion: '2025' },
  { code: 'WSA10024', num: 24, label: '窒息',               keywords: ['窒息'],                         category: 'basic', gbVersion: '2025' },
  { code: 'WSA10025', num: 25, label: '滑坡',               keywords: ['滑坡', '滑移'],                 category: 'basic', gbVersion: '2025', isNew: true },
  { code: 'WSA10026', num: 26, label: '泄漏',               keywords: ['泄漏', '泄漏物'],               category: 'basic', gbVersion: '2025', isNew: true },
  { code: 'WSA10099', num: 27, label: '其他',               keywords: [],                               category: 'basic', gbVersion: '2025' }
]

/**
 * GB 6441-2025 按事故对人身伤害程度分类（第 4.2 条，4 类）
 * 用于 A4 风险矩阵的严重度行标签
 */
export const GB6441_INJURY_GRADES_2025 = [
  { code: 'WSA20001', num: 1, label: '零伤亡事故', severityId: 1, enLabel: 'Negligible' },
  { code: 'WSA20002', num: 2, label: '轻伤事故',   severityId: 2, enLabel: 'Minor' },
  { code: 'WSA20003', num: 3, label: '重伤事故',   severityId: 4, enLabel: 'Major' },
  { code: 'WSA20004', num: 4, label: '死亡事故',   severityId: 5, enLabel: 'Catastrophic' }
]

/**
 * 1986 版 20 类 → 2025 版 27 类映射表
 * 1986 版被删除的 7 类（冒顶片帮/透水/放炮/火药爆炸/瓦斯爆炸/锅炉爆炸/其他爆炸）
 * 按 GB 6441-2025 各类型定义归入最贴近的新分类。
 *
 * 已核对原文: bioazhun/GB+6441-2025(1).pdf 第 5 页 i 项（删除清单）+ 第 8-9 页（类型定义）
 */
export const GB6441_LEGACY_MAP = {
  '物体打击': 'WSA10001',
  '车辆伤害': ['WSA10002', 'WSA10003'],   // 2025 拆为厂内/道路车辆致害
  '机械伤害': 'WSA10004',                  // 2025 改名"机械致害"
  '起重伤害': 'WSA10005',                  // 2025 改名"起重致害"
  '触电': 'WSA10006',
  '淹溺': 'WSA10007',
  '灼烫': 'WSA10008',
  '火灾': 'WSA10009',
  '高处坠落': 'WSA10010',
  '坍塌': 'WSA10012',
  '冒顶片帮': 'WSA10012',   // 1986 删除，归入坍塌（冒顶片帮属坍塌类）
  '透水': 'WSA10013',       // 1986 删除，归入水害（透水属水害）
  '放炮': 'WSA10019',       // 1986 删除，归入民用爆炸物品爆炸（工程爆破属民用爆炸物品）
  '火药爆炸': 'WSA10019',   // 1986 删除，归入民用爆炸物品爆炸（工业火药属民用爆炸物品）
  '瓦斯爆炸': 'WSA10016',   // 1986 删除，归入可燃气体爆炸（瓦斯属可燃气体）
  '锅炉爆炸': 'WSA10014',   // 1986 删除，归入容器爆炸（锅炉属容器）
  '容器爆炸': 'WSA10014',
  '其他爆炸': 'WSA10099',   // 1986 删除，无法明确归类时归"其他"（WSA10099）
  '中毒和窒息': ['WSA10023', 'WSA10024'],  // 2025 拆为中毒/窒息
  '其他伤害': 'WSA10099'    // 2025 改名"其他"，编码 WSA10099
}

/**
 * 向后兼容: 旧代码引用 GB6441_CATEGORIES（1986 版 20 类）
 * 保留导出但标记为 deprecated，新代码应使用 GB6441_CATEGORIES_2025
 * @deprecated 请使用 GB6441_CATEGORIES_2025
 */
export const GB6441_CATEGORIES = GB6441_CATEGORIES_2025.map((c) => ({
  code: c.code,
  label: c.label,
  keywords: c.keywords
}))

/**
 * 事故等级（国务院令第493号第三条，仍现行有效）
 * deathRange: [下限, 上限)，上限 Infinity 表示无上限
 */
export const ACCIDENT_GRADES = [
  { code: 'A', label: '一般事故',     deathRange: [0, 3],       color: '#eab308' },
  { code: 'B', label: '较大事故',     deathRange: [3, 10],      color: '#f97316' },
  { code: 'C', label: '重大事故',     deathRange: [10, 30],     color: '#ef4444' },
  { code: 'D', label: '特别重大事故', deathRange: [30, Infinity], color: '#991b1b' }
]

/**
 * 根据事故类型文本匹配 GB 6441-2025 类别（基于 27 类 + WSA 编码）
 * @param {string} accidentType 事故类型文本
 * @returns {{code:string,label:string}} 匹配的类别，无匹配返回"其他"(WSA10099)
 */
export function mapToGB6441Category(accidentType) {
  const text = String(accidentType ?? '').trim()
  if (!text) return GB6441_CATEGORIES_2025[26] // 其他 (WSA10099)

  // 1. 先精确匹配 2025 类别标签
  for (const category of GB6441_CATEGORIES_2025) {
    if (text === category.label) return category
  }

  // 2. 再按 keywords 模糊匹配
  for (const category of GB6441_CATEGORIES_2025) {
    if (category.keywords.some((keyword) => text.includes(keyword))) {
      return category
    }
  }

  // 3. 尝试通过 1986 版 LEGACY_MAP 映射
  const legacy = GB6441_LEGACY_MAP[text]
  if (legacy) {
    const code = Array.isArray(legacy) ? legacy[0] : legacy
    const found = GB6441_CATEGORIES_2025.find((c) => c.code === code)
    if (found) return found
  }

  return GB6441_CATEGORIES_2025[26] // 其他 (WSA10099)
}

/**
 * 将 1986 版事故类型映射到 2025 版 WSA 编码（可能返回多个，用于历史数据迁移）
 * @param {string} legacyType 1986 版事故类型文本
 * @returns {string[]} WSA 编码数组（空数组表示无映射）
 */
export function mapLegacy1986To2025(legacyType) {
  const text = String(legacyType ?? '').trim()
  if (!text) return []

  // 直接查 LEGACY_MAP
  if (GB6441_LEGACY_MAP[text]) {
    const v = GB6441_LEGACY_MAP[text]
    return Array.isArray(v) ? v : [v]
  }

  // 尝试 keywords 匹配 1986 旧标签
  for (const [legacyKey, wsa] of Object.entries(GB6441_LEGACY_MAP)) {
    if (text.includes(legacyKey) || legacyKey.includes(text)) {
      return Array.isArray(wsa) ? wsa : [wsa]
    }
  }

  // 兜底: 走 2025 类别匹配
  const matched = mapToGB6441Category(text)
  return matched ? [matched.code] : ['WSA10099']
}

/**
 * 根据 WSA 编码获取类别详情
 * @param {string} code WSA 编码（如 'WSA10009'）
 * @returns {{code:string,num:number,label:string}|null}
 */
/**
 * 叙述字段消歧规则：仅用于在 mapToGB6441Category 落到"其他"时，
 * 进一步从事故记录自身的叙述文本（直接原因/事故名称/化工工艺/行业…）中
 * 认回一个更具体的 GB 6441-2025 子类型。
 *
 * 约束（保证真实，不编造）：
 *  - 仅当记录文本中确实出现高置信度关键词时才改写；
 *  - 关键词按"特异性从高到低"排序，命中即返回，避免误判；
 *  - 任何无法判定的仍返回"其他"(WSA10099)，绝不强填。
 */
const CATEGORY_DISAMBIGUATION = [
  { code: 'WSA10020', label: '烟花爆竹爆炸', keys: ['烟花爆竹', '烟花', '爆竹'] },
  { code: 'WSA10019', label: '民用爆炸物品爆炸', keys: ['炸药', '火药', '雷管', '民用爆炸物品', '爆破', '放炮', '爆炸物品', '氯酸钠', '硝酸钾', '亚氯酸钠', '发泡剂', '双氧水', '过氧化'] },
  { code: 'WSA10018', label: '粉尘爆炸', keys: ['粉尘', '煤尘', '铝粉', '面粉', '淀粉', '木粉', '糖粉', '砂光', '密度板'] },
  { code: 'WSA10015', label: '管道爆炸', keys: ['管道', '管线'] },
  { code: 'WSA10017', label: '可燃液体蒸气爆炸', keys: ['可燃液体', '液体蒸气', '汽油', '柴油', '蒸气爆炸'] },
  { code: 'WSA10021', label: '其他可燃固体爆炸', keys: ['电石', '可燃固体'] },
  { code: 'WSA10022', label: '高温熔融物爆炸', keys: ['高温熔融', '钢水', '铁水', '熔融', '熔体', '浇铸', '铸井', '铝液', '铝棒', '结晶器'] },
  { code: 'WSA10014', label: '容器爆炸', keys: ['锅炉', '压力容器', '气瓶', '储罐', '油罐', '反应釜', '反应锅', '蒸馏釜', '蒸压釜', '转化器', '冷凝器', '钢瓶', '槽车'] },
  { code: 'WSA10016', label: '可燃气体爆炸', keys: ['瓦斯', '燃气', '天然气', '煤气', '甲烷', '可燃气', '液化气', '氢气', '丁烷', '油漆', '喷漆'] }
]

/**
 * 事故级别分类（在 mapToGB6441Category 基础上做基于原文的真实消歧）。
 * 优先用 事故类型 字段；仅当它落到"其他"时，再扫描事故记录自身的叙述字段，
 * 把明确写着的子类型认回。仍无法判定的返回"其他"(WSA10099)。
 *
 * 用途：historicalRisk 矩阵的行标签。不改 GB 6441-2025 原映射，
 * 仅在"其他"兜底时做来自记录原文的补充分类，保证真实、不编造。
 *
 * @param {object} accident 事故记录（至少含 事故类型 字段）
 * @returns {{code:string,label:string}} 匹配类别
 */
export function classifyAccidentCategory(accident = {}) {
  const base = mapToGB6441Category(accident?.['事故类型'] ?? '')
  if (base.label !== '其他') return base
  const haystack = [
    accident?.['事故类型'], accident?.['化工工艺'], accident?.['行业'],
    accident?.['直接原因'], accident?.['间接原因'], accident?.['事故名称'],
    accident?.['单元操作'], accident?.['工艺设备'], accident?.['工艺操作']
  ].filter(Boolean).join(' ')
  for (const rule of CATEGORY_DISAMBIGUATION) {
    if (rule.keys.some((key) => haystack.includes(key))) {
      const found = GB6441_CATEGORIES_2025.find((c) => c.code === rule.code)
      if (found) return found
    }
  }
  return base // 仍"其他"
}

export function getCategoryByCode(code) {
  return GB6441_CATEGORIES_2025.find((c) => c.code === code) || null
}

/**
 * 根据死亡人数匹配事故等级（国务院 493 号令，仍现行有效）
 * @param {number} deaths 死亡人数
 * @returns {{code:string,label:string,color:string}} 匹配的等级
 */
export function mapToAccidentGrade(deaths) {
  const count = Number(deaths)
  const safeCount = Number.isFinite(count) ? count : 0
  for (const grade of ACCIDENT_GRADES) {
    const [min, max] = grade.deathRange
    if (safeCount >= min && safeCount < max) {
      return grade
    }
  }
  return ACCIDENT_GRADES[0] // 一般事故
}
