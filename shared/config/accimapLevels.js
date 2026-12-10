export const ACCIMAP_LEVELS = [
  { id: 6, key: 'government', label: '政府政策与预算', color: '#dc2626', order: 0 },
  { id: 5, key: 'regulation', label: '监管机构与协会', color: '#ea580c', order: 1 },
  { id: 4, key: 'enterprise', label: '企业管理', color: '#f59e0b', order: 2 },
  { id: 3, key: 'technology', label: '技术与运营管理', color: '#eab308', order: 3 },
  { id: 2, key: 'accidentProgress', label: '事故进展与人员活动', color: '#84cc16', order: 4 },
  { id: 1, key: 'equipment', label: '设备与环境', color: '#3b82f6', order: 5 }
]

/**
 * AcciMap 六层级级权重（v1.2 C1 统一定义）
 *
 * 1-indexed：键与 ACCIMAP_LEVELS[].id 对齐（1=设备与环境，6=政府政策与预算）
 * 梯度方向：高层级（政府/监管）权重更高，反映 Rasmussen 的系统性致因分层思想——
 * 越靠近根因层（决策/监管）的致因，对事故链路的系统性贡献越大。
 *
 * 理论依据：
 *   Rasmussen, J. (1997). Risk management in a dynamic society: A modelling problem.
 *   Safety Science, 27(2-3), 183-213. §5 "Socio-technical hierarchy" 与 AcciMap 分层
 *
 * 使用位置：
 *   - src/services/accimapCascade.js 路径权重与基线贡献
 *   - 后续若 accimapInference.js 需要层级加权，统一从此处导入
 *
 * 注意：
 *   - server/services/workbench/accimapLayers.js 仅做节点分组，不做加权，无需导入
 *   - accimapInference.js 的 INFERENCE_WEIGHT_PROFILE 是信号权重（causeFrequency 等），
 *     与此处层级权重语义不同，由 A5 单独归一化
 */
export const ACCIMAP_LEVEL_WEIGHT = Object.freeze({
  6: 1.25, // 政府政策与预算
  5: 1.15, // 监管机构与协会
  4: 1.05, // 企业管理
  3: 1.0,  // 技术与运营管理（基线）
  2: 0.9,  // 事故进展与人员活动
  1: 0.8   // 设备与环境
})

export function getLevelWeight(levelId) {
  return ACCIMAP_LEVEL_WEIGHT[Number(levelId)] ?? 1.0
}

export const SECONDARY_CAUSES = [
  { num: 1,  levelId: 6, label: '政策执行与属地管理不力' },
  { num: 2,  levelId: 6, label: '安全监管管理漏洞' },
  { num: 3,  levelId: 6, label: '缺乏指导与整改执行' },
  { num: 4,  levelId: 6, label: '重大安全检查缺陷与执法不力' },
  { num: 5,  levelId: 6, label: '安全问责与监督缺位' },
  { num: 6,  levelId: 6, label: '监管与法律执行不到位' },
  { num: 7,  levelId: 5, label: '综合监管与安全监督不力' },
  { num: 8,  levelId: 5, label: '重大危险源与风险评估监督缺失' },
  { num: 9,  levelId: 5, label: '隐患识别与整改落实低效' },
  { num: 10, levelId: 5, label: '环境与安全法律执行差距' },
  { num: 11, levelId: 4, label: '安全责任与管理落实差' },
  { num: 12, levelId: 4, label: '安全管理体系与意识薄弱' },
  { num: 13, levelId: 4, label: '安全规程与隐患检测不足' },
  { num: 14, levelId: 4, label: '违规行为与安全监督松懈' },
  { num: 15, levelId: 4, label: '培训与应急管理缺陷' },
  { num: 16, levelId: 4, label: '安全防护与合规性缺乏' },
  { num: 17, levelId: 4, label: '安全文化建设与管理低效' },
  { num: 18, levelId: 3, label: '管理决策与内部协调失误' },
  { num: 19, levelId: 3, label: '内部监督与风险控制差距' },
  { num: 20, levelId: 3, label: '安全培训与文化发展不足' },
  { num: 21, levelId: 3, label: '应急准备与专业能力不足' },
  { num: 22, levelId: 3, label: '系统安全管理与监管失灵' },
  { num: 23, levelId: 2, label: '应急响应失败' },
  { num: 24, levelId: 2, label: '违规操作' },
  { num: 25, levelId: 2, label: '操作安全标准不充分' },
  { num: 26, levelId: 2, label: '操作不当' },
  { num: 27, levelId: 1, label: '物料控制失效' },
  { num: 28, levelId: 1, label: '安全设备故障与监管缺失' },
  { num: 29, levelId: 1, label: '设备故障' },
  { num: 30, levelId: 1, label: '高风险工艺与设备缺陷' }
]

export function getLevelById(id) {
  return ACCIMAP_LEVELS.find(l => l.id === id)
}

export function getCauseByNum(num) {
  return SECONDARY_CAUSES.find(c => c.num === num)
}

export function getCausesByLevelId(levelId) {
  return SECONDARY_CAUSES.filter(c => c.levelId === levelId)
}

export function getLevelIdForEntityType(type) {
  const map = {
    '事故': 1, '直接原因': 1, '工艺设备': 1,
    '间接原因': 2, '单元操作': 2, '工艺操作': 2,
    '运营阶段': 3, '化工工艺': 3, '事故类型': 1,
    '行业': 4, '省份': 6
  }
  return map[type] || 3
}
