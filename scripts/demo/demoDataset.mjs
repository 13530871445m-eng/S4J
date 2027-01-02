/**
 * S4J 合成演示数据集（虚构，非真实事故）。
 *
 * 全部企业、地点、人员、时间、事故经过与数值均为虚构，仅用于干净 clone 后的
 * 本地演示与流程验证。每条记录均带 `数据属性` 与 `是否合成演示: true` 标记；
 * 该数据集只写入独立的演示库（server/data/demo.sqlite），不得进入正式快照。
 */
import { SYNTHETIC_DEMO_MARKER } from '../../shared/services/syntheticDemo.js'

export const DEMO_SOURCE_NAME = 'synthetic-demo-showcase-v1'
export const DEMO_IMPORTED_AT = '2026-12-01T00:00:00.000Z'
export const DEMO_DATA_NOTICE = SYNTHETIC_DEMO_MARKER
export const DEMO_DB_FILENAME = 'demo.sqlite'
export const DEMO_WORKSPACE_DIRNAME = 'demo-workspace'
export const DEMO_RECORD_COUNT = 16

export const FIVE_WHY_DEFAULT_QUESTIONS = Object.freeze([
  '为什么发生？',
  '为什么会出现该原因？',
  '为什么屏障没有挡住？',
  '为什么管理没有发现？',
  '为什么系统允许其发生？'
])

function gradeForDeaths(deaths) {
  if (deaths >= 30) return '特别重大事故'
  if (deaths >= 10) return '重大事故'
  if (deaths >= 3) return '较大事故'
  return '一般事故'
}

function toAccident(spec) {
  const [year, month, day] = spec.date.split('-')
  return {
    id: spec.id,
    时间: spec.date,
    年: year,
    月: String(Number(month)),
    日: String(Number(day)),
    事故名称: `【合成演示】${spec.name}`,
    涉事单位: `${spec.company}（虚构）`,
    省份: '虚构省',
    事故类型: spec.type,
    化工工艺: spec.chemProcess,
    是否为危险化学品: spec.hazardChem ?? '是',
    事故等级: gradeForDeaths(spec.deaths),
    死亡人数: spec.deaths,
    受伤人数: spec.injuries,
    经济损失: `${spec.loss}万元`,
    单元操作: spec.unitOp,
    工艺设备: spec.equipment,
    工艺操作: spec.operation,
    运营阶段: spec.stage,
    行业: spec.industry,
    直接原因: spec.direct,
    间接原因: spec.indirect,
    网址: '',
    风险点编码: `DEMO-RP-${spec.id}`,
    风险点类型: spec.riskType ?? '工艺设备设施',
    作业活动分类: spec.workActivity ?? '生产运行',
    所在车间: spec.workshop ?? '示例车间',
    所在班组: spec.team ?? '示例班组',
    事故发生可能性L: spec.lec[0],
    暴露频率E: spec.lec[1],
    后果严重性C: spec.lec[2],
    工程技术措施: spec.prevention[0],
    管理措施: spec.prevention[1],
    培训教育措施: spec.prevention[2],
    个体防护措施: spec.prevention[3],
    应急处置措施: spec.prevention[4],
    车间级责任人: '虚构责任人甲',
    班组级责任人: '虚构责任人乙',
    数据属性: SYNTHETIC_DEMO_MARKER,
    是否合成演示: true,
    演示说明: '本记录由 S4J 合成演示数据集生成，企业、地点、人员、时间与经过均为虚构，不代表任何真实事故。',
    accimapCauses: [...spec.causes]
  }
}

const DEMO_SPECS = [
  {
    id: 9001,
    date: '2025-03-12',
    name: '示例化工储运公司甲醇储罐区输送泵泄漏火灾事故',
    company: '示例化工储运有限公司',
    type: '火灾',
    chemProcess: '甲醇常压储存与输送',
    unitOp: '储罐输送',
    equipment: '甲醇储罐与输送泵',
    operation: '甲醇储罐区物料输送',
    stage: '正常运行',
    industry: '化学原料和化学制品制造业',
    deaths: 2,
    injuries: 5,
    loss: 860,
    direct: '甲醇输送泵机械密封失效，甲醇液体泄漏后在泵区围堰内积聚，静电放电引燃泄漏液体形成池火。',
    indirect: '储罐区设备巡检和密封件更换周期管理不到位；泵区静电接地检测记录缺失；可燃气体报警器未按周期标定。',
    prevention: [
      '更换甲醇输送泵机械密封并增设泄漏在线监测与联锁停泵。',
      '建立密封件更换周期台账和储罐区巡检复核制度。',
      '开展甲醇泄漏处置与静电防护专项培训并考核。',
      '配备防静电工作服、防化手套和正压式空气呼吸器。',
      '修订泵区泄漏火灾现场处置方案并每半年演练。'
    ],
    lec: [3, 6, 15],
    causes: [29, 27, 24, 19, 13, 8],
    workshop: '储运车间',
    team: '罐区三班',
    measureStatuses: ['已闭环', '整改中'],
    fiveWhy: [
      '甲醇输送泵机械密封失效，甲醇泄漏后被静电引燃。',
      '密封件超过更换周期仍继续使用，泵区巡检未发现渗漏。',
      '可燃气体报警器未按期标定，泄漏初期未被及时发现。',
      '设备巡检和报警器标定计划执行缺少复核。',
      '储罐区设备完整性管理制度未落实到检查清单和责任人。'
    ],
    session: {
      method: 'AcciMap',
      hypothesis: '泵密封失效叠加报警器失效，使泄漏在点火前未被发现。',
      evidence: ['合成演示：泵检修记录', '合成演示：报警器标定记录', '合成演示：现场巡检表'],
      conclusion: '优先恢复报警器标定与密封件周期管理，补充泵区泄漏联锁。'
    }
  },
  {
    id: 9002,
    date: '2025-11-08',
    name: '示例化工储运公司甲醇储罐呼吸阀堵塞泄漏可燃液体蒸气爆炸事故',
    company: '示例化工储运有限公司',
    type: '可燃液体蒸气爆炸',
    chemProcess: '甲醇常压储存与输送',
    unitOp: '储罐储存',
    equipment: '甲醇储罐与呼吸阀',
    operation: '甲醇储罐区储存与收发料',
    stage: '正常运行',
    industry: '化学原料和化学制品制造业',
    deaths: 3,
    injuries: 8,
    loss: 1280,
    direct: '甲醇储罐呼吸阀堵塞导致罐内超压，甲醇蒸气从人孔法兰泄漏并在罐区积聚，遇点火源发生可燃液体蒸气爆炸。',
    indirect: '储罐呼吸阀和阻火器检查维护缺失；甲醇储罐区可燃气体报警器未按周期标定；储罐区检维修动火管理不严。',
    prevention: [
      '清理并校验甲醇储罐呼吸阀、阻火器，增设罐内压力监测报警。',
      '建立呼吸阀与阻火器定期检查维护台账和动火审批复核。',
      '开展甲醇储罐超压泄漏与蒸气爆炸风险专项培训。',
      '配备防静电服、防毒面具和便携式可燃气体检测仪。',
      '完善罐区泄漏爆炸应急预案并组织联合演练。'
    ],
    lec: [3, 6, 40],
    causes: [29, 26, 24, 18, 14, 9, 3],
    workshop: '储运车间',
    team: '罐区一班',
    measureStatuses: ['已验证', '待办'],
    fiveWhy: [
      '甲醇储罐呼吸阀堵塞超压，蒸气从人孔法兰泄漏后被引燃。',
      '呼吸阀和阻火器未按周期检查维护，堵塞未被发现。',
      '罐区可燃气体报警器未按期标定，泄漏蒸气未被探测。',
      '储罐附件维护计划缺少复核和闭环验证。',
      '储罐完整性管理制度未明确呼吸阀检查频次与责任人。'
    ]
  },
  {
    id: 9003,
    date: '2024-07-19',
    name: '示例精细化工公司溶剂储罐区检修动火引燃残留可燃液体火灾事故',
    company: '示例精细化工有限公司',
    type: '火灾',
    chemProcess: '溶剂储存与周转',
    unitOp: '储罐检修',
    equipment: '溶剂储罐与地沟',
    operation: '储罐区检维修动火',
    stage: '停车检修',
    industry: '化学原料和化学制品制造业',
    deaths: 0,
    injuries: 3,
    loss: 320,
    direct: '检修人员在溶剂储罐区动火作业前未清理地沟残留可燃液体，焊渣引燃残留溶剂形成火灾。',
    indirect: '储罐区动火作业审批和清理确认制度未执行；可燃气体检测缺失；检维修承包商安全管理不到位。',
    prevention: [
      '动火前对储罐区地沟和低洼处进行清理并强制通风检测。',
      '执行动火作业许可和承包商入场安全确认制度。',
      '对检修人员和承包商开展动火作业专项培训。',
      '配备阻燃工作服、防护面罩和便携式可燃气体检测仪。',
      '完善储罐区火灾应急处置卡和初期灭火演练。'
    ],
    lec: [3, 3, 7],
    causes: [27, 24, 15],
    workshop: '储罐区',
    team: '检维修班',
    measureStatuses: ['待办', '待办']
  },
  {
    id: 9004,
    date: '2025-05-23',
    name: '示例新材料公司反应釜冷却失效超压容器爆炸事故',
    company: '示例新材料有限公司',
    type: '容器爆炸',
    chemProcess: '放热聚合反应',
    unitOp: '反应釜',
    equipment: '聚合反应釜与冷却夹套',
    operation: '反应釜投料升温',
    stage: '正常运行',
    industry: '化学原料和化学制品制造业',
    deaths: 4,
    injuries: 6,
    loss: 1560,
    direct: '反应釜夹套冷却水中断，放热反应失控超温超压，安全阀起跳后压力仍继续上升导致反应釜釜体撕裂爆炸。',
    indirect: '反应温度联锁保护未投用；冷却水备用泵未按规程切换；工艺报警响应和紧急处置滞后。',
    prevention: [
      '恢复反应釜温度联锁和冷却水低流量报警，增设紧急冷却旁路。',
      '建立冷却水备用泵定期切换试验和联锁投用确认制度。',
      '开展反应失控工况识别和紧急处置专项培训。',
      '配备耐高温防护服、防化手套和紧急洗眼设施。',
      '修订反应釜超温超压现场处置方案并每季度演练。'
    ],
    lec: [3, 6, 40],
    causes: [28, 26, 22, 19, 13, 7],
    workshop: '聚合车间',
    team: '反应一班',
    measureStatuses: ['已闭环', '待办'],
    fiveWhy: [
      '反应釜冷却水中断，放热反应失控超压导致釜体撕裂爆炸。',
      '冷却水备用泵未按规程切换，夹套冷却流量持续不足。',
      '反应温度联锁保护未投用，超温时未能自动切断进料。',
      '联锁投用确认和报警响应检查缺少复核。',
      '工艺安全管理未把联锁完好性纳入日常检查和问责。'
    ],
    session: {
      method: 'AcciMap',
      hypothesis: '冷却失效是触发事件，联锁未投用使事故链失去最后屏障。',
      evidence: ['合成演示：DCS 趋势截图', '合成演示：联锁投用记录', '合成演示：备用泵切换规程'],
      conclusion: '先恢复温度联锁并验证备用泵自动切换，再复核操作规程。'
    }
  },
  {
    id: 9005,
    date: '2024-09-14',
    name: '示例高分子材料公司反应釜投料比例错误超压容器爆炸事故',
    company: '示例高分子材料有限公司',
    type: '容器爆炸',
    chemProcess: '引发剂聚合反应',
    unitOp: '反应釜',
    equipment: '反应釜与计量投料系统',
    operation: '反应釜投料与升温',
    stage: '正常运行',
    industry: '化学原料和化学制品制造业',
    deaths: 2,
    injuries: 4,
    loss: 980,
    direct: '操作人员未核对配方投料比例，引发剂过量导致反应釜内反应速率异常升高，放热失控超压造成反应釜容器爆炸。',
    indirect: '投料复核制度未执行；反应釜配方权限管理缺失；操作规程培训和安全交底不足。',
    prevention: [
      '在计量投料系统设置配方校验和超量联锁。',
      '执行投料双人复核和配方变更审批制度。',
      '开展反应釜投料比例与超压风险专项培训。',
      '配备防化服、防护面罩和紧急撤离报警装置。',
      '完善反应釜超压泄漏应急预案并组织演练。'
    ],
    lec: [3, 6, 15],
    causes: [30, 25, 20, 14, 9],
    workshop: '合成车间',
    team: '投料二班',
    measureStatuses: ['整改中', '待办']
  },
  {
    id: 9006,
    date: '2023-06-27',
    name: '示例树脂公司高压反应釜检修后带压试车容器爆炸事故',
    company: '示例树脂有限公司',
    type: '容器爆炸',
    chemProcess: '树脂合成',
    unitOp: '反应釜检修',
    equipment: '高压反应釜',
    operation: '检修后试车',
    stage: '检修后试车',
    industry: '化学原料和化学制品制造业',
    deaths: 1,
    injuries: 2,
    loss: 210,
    direct: '高压反应釜检修后未确认泄压隔离，带压试车时釜盖密封失效，物料喷出并发生容器爆炸。',
    indirect: '检维修能量隔离和作业许可制度未执行；压力表校验失效；试车方案审批不到位。',
    prevention: [
      '检修后试车前执行能量隔离、泄压确认和压力表校验。',
      '建立检维修作业许可和试车方案审批制度。',
      '对检维修人员开展能量隔离和带压风险培训。',
      '配备防化面罩、防化服和便携式压力检测工具。',
      '完善高压反应釜泄漏爆炸应急处置方案。'
    ],
    lec: [1, 3, 7],
    causes: [28, 29, 19],
    workshop: '树脂车间',
    team: '检维修班',
    measureStatuses: ['已验证', '待办']
  },
  {
    id: 9007,
    date: '2025-08-05',
    name: '示例水务化工公司污水调节池清淤硫化氢中毒窒息事故',
    company: '示例水务化工有限公司',
    type: '中毒',
    chemProcess: '污水处理',
    unitOp: '污水调节池',
    equipment: '污水调节池与通风检测设备',
    operation: '有限空间清淤',
    stage: '清淤作业',
    industry: '水的生产和供应业',
    deaths: 3,
    injuries: 4,
    loss: 560,
    direct: '作业人员未通风检测即进入污水调节池清淤，池内高浓度硫化氢导致作业人员中毒并缺氧窒息。',
    indirect: '有限空间作业审批和气体检测制度未执行；现场监护人擅自离岗；救援人员未佩戴呼吸防护器具盲目施救。',
    prevention: [
      '配置强制通风设备和硫化氢、氧含量连续检测报警装置。',
      '严格执行有限空间作业审批、监护和气体检测制度。',
      '开展有限空间中毒窒息风险与科学施救专项培训。',
      '配备正压式空气呼吸器、安全绳和全身式安全带。',
      '修订有限空间事故应急预案并组织实战演练。'
    ],
    lec: [6, 6, 15],
    causes: [29, 24, 23, 21, 15, 10],
    workshop: '污水处理站',
    team: '清淤作业班',
    measureStatuses: ['已闭环', '已验证'],
    fiveWhy: [
      '作业人员未通风检测进入调节池，硫化氢中毒并缺氧窒息。',
      '有限空间作业审批和气体检测制度没有执行。',
      '现场监护人离岗，未能阻止人员进入和盲目施救。',
      '有限空间作业检查和监护履职缺少复核。',
      '特殊作业管理制度未覆盖清淤委外作业和救援器材配置。'
    ],
    session: {
      method: 'AcciMap',
      hypothesis: '作业许可、气体检测和监护三道屏障同时失效导致中毒窒息扩大。',
      evidence: ['合成演示：有限空间作业票', '合成演示：气体检测记录', '合成演示：清淤委外合同'],
      conclusion: '恢复作业审批与连续检测，补充呼吸防护和监护考核。'
    }
  },
  {
    id: 9008,
    date: '2024-04-16',
    name: '示例环保科技公司污水池有限空间清淤硫化氢中毒事故',
    company: '示例环保科技有限公司',
    type: '中毒',
    chemProcess: '污水处理',
    unitOp: '污水池',
    equipment: '污水池与气体检测仪',
    operation: '污水池清淤',
    stage: '清淤作业',
    industry: '水的生产和供应业',
    deaths: 2,
    injuries: 5,
    loss: 480,
    direct: '清淤人员进入污水池前未进行通风和硫化氢检测，高浓度硫化氢积聚导致中毒。',
    indirect: '有限空间作业审批和气体检测制度未执行；监护人脱岗；应急救援器材配置缺失。',
    prevention: [
      '污水池清淤前实施强制通风并连续检测硫化氢和氧含量。',
      '执行有限空间作业审批、监护和气体检测记录制度。',
      '开展污水池有限空间中毒风险与救援培训。',
      '配置正压式空气呼吸器和三脚架救援装置。',
      '完善污水池中毒窒息应急处置方案并演练。'
    ],
    lec: [6, 3, 15],
    causes: [29, 23, 21, 15, 8],
    workshop: '污水处理站',
    team: '清淤作业班',
    measureStatuses: ['整改中', '待办']
  },
  {
    id: 9009,
    date: '2023-10-21',
    name: '示例化工公司泵房地沟一氧化碳积聚人员窒息事故',
    company: '示例化工有限公司',
    type: '窒息',
    chemProcess: '废气收集处理',
    unitOp: '泵房巡检',
    equipment: '泵房与地沟排风设施',
    operation: '泵房巡检',
    stage: '正常运行',
    industry: '化学原料和化学制品制造业',
    deaths: 1,
    injuries: 1,
    loss: 120,
    direct: '泵房地沟排风停用，一氧化碳在低洼地沟内积聚，巡检人员未检测即进入导致窒息。',
    indirect: '地沟排风设施维护缺失；有毒有害气体检测制度未落实；巡检作业安全培训不足。',
    prevention: [
      '恢复地沟排风并增设一氧化碳固定式检测报警。',
      '建立地沟排风设施巡检和有毒品检测制度。',
      '开展受限低洼区域气体中毒窒息风险培训。',
      '配备便携式一氧化碳检测仪和正压式空气呼吸器。',
      '完善泵房窒息事故应急处置卡。'
    ],
    lec: [3, 3, 7],
    causes: [27, 26, 15],
    workshop: '泵房',
    team: '巡检班',
    measureStatuses: ['待办', '待办']
  },
  {
    id: 9010,
    date: '2025-01-18',
    name: '示例食品配料公司淀粉投料口粉尘云爆炸事故',
    company: '示例食品配料有限公司',
    type: '粉尘爆炸',
    hazardChem: '否',
    chemProcess: '淀粉配料混合',
    unitOp: '投料口',
    equipment: '淀粉投料口与布袋除尘设施',
    operation: '淀粉拆包投料',
    stage: '正常运行',
    industry: '食品制造业',
    deaths: 2,
    injuries: 9,
    loss: 750,
    direct: '投料口除尘设施停用，淀粉粉尘在投料斗附近悬浮聚集形成粉尘云，遇电气火花发生粉尘爆炸。',
    indirect: '除尘系统维护缺失；投料设备未进行防爆改造；粉尘清扫制度不落实。',
    prevention: [
      '恢复投料口除尘并选用防爆电气设备，增设泄爆口。',
      '建立除尘系统维护和粉尘清扫检查制度。',
      '开展粉尘防爆和投料作业专项培训。',
      '配备防静电工作服、防尘口罩和护目镜。',
      '修订粉尘爆炸应急处置方案并组织演练。'
    ],
    lec: [3, 6, 15],
    causes: [30, 29, 19, 13, 7, 2],
    workshop: '配料车间',
    team: '投料一班',
    measureStatuses: ['已验证', '整改中'],
    fiveWhy: [
      '淀粉投料口形成粉尘云，遇电气火花发生粉尘爆炸。',
      '投料口除尘设施停用，粉尘在投料斗附近持续积聚。',
      '投料设备未防爆改造，电气管线产生点火源。',
      '除尘设施维护和防爆检查缺少复核。',
      '粉尘防爆管理制度未覆盖停用设备审批和清扫责任。'
    ],
    session: {
      method: 'AcciMap',
      hypothesis: '除尘停用使粉尘云形成，非防爆电气提供点火源。',
      evidence: ['合成演示：除尘维护记录', '合成演示：投料口照片', '合成演示：电气检查表'],
      conclusion: '恢复除尘并完成防爆改造，建立停用审批和清扫检查。'
    }
  },
  {
    id: 9011,
    date: '2024-12-03',
    name: '示例农产加工公司淀粉车间二次粉尘爆炸事故',
    company: '示例农产加工有限公司',
    type: '粉尘爆炸',
    hazardChem: '否',
    chemProcess: '淀粉加工',
    unitOp: '淀粉车间',
    equipment: '淀粉车间与除尘系统',
    operation: '淀粉投料与输送',
    stage: '正常运行',
    industry: '食品制造业',
    deaths: 3,
    injuries: 12,
    loss: 1100,
    direct: '淀粉车间初次爆炸后沉积粉尘被扬起，形成二次粉尘云，遇残留火源发生二次粉尘爆炸。',
    indirect: '除尘系统维护缺失；粉尘清扫制度不落实；车间防爆改造和泄爆设施不足。',
    prevention: [
      '完善淀粉车间除尘、泄爆和隔爆设施。',
      '建立粉尘清扫和除尘系统维护检查制度。',
      '开展淀粉粉尘爆炸风险与应急处置培训。',
      '配备防静电工作服、防尘口罩和护目镜。',
      '修订淀粉车间粉尘爆炸应急预案并演练。'
    ],
    lec: [3, 6, 40],
    causes: [30, 28, 19, 13, 8],
    workshop: '淀粉车间',
    team: '生产二班',
    measureStatuses: ['待办', '待办']
  },
  {
    id: 9012,
    date: '2023-03-09',
    name: '示例木业公司木粉除尘管道粉尘爆炸事故',
    company: '示例木业有限公司',
    type: '粉尘爆炸',
    hazardChem: '否',
    chemProcess: '木材加工除尘',
    unitOp: '除尘管道',
    equipment: '木粉除尘管道与风机',
    operation: '木粉收集除尘',
    stage: '正常运行',
    industry: '木材加工和木、竹、藤、棕、草制品业',
    deaths: 1,
    injuries: 4,
    loss: 390,
    direct: '木粉除尘管道内粉尘积聚，风机入口火花引燃管道内木粉，发生粉尘爆炸并沿除尘管道传播。',
    indirect: '除尘管道清灰维护缺失；风机未设置火花探测和抑爆装置；粉尘防爆培训不足。',
    prevention: [
      '在木粉除尘风机入口设置火花探测和喷淋抑爆装置。',
      '建立除尘管道清灰维护和风机检查制度。',
      '开展木粉粉尘爆炸风险和清灰作业培训。',
      '配备防静电工作服和防尘口罩。',
      '完善除尘管道粉尘爆炸应急处置方案。'
    ],
    lec: [1, 6, 7],
    causes: [28, 26, 18],
    workshop: '木工车间',
    team: '除尘班',
    measureStatuses: ['待办', '待办']
  },
  {
    id: 9013,
    date: '2026-02-11',
    name: '示例燃气化工公司天然气管道法兰泄漏爆炸事故',
    company: '示例燃气化工有限公司',
    type: '可燃气体爆炸',
    chemProcess: '天然气输送',
    unitOp: '管道输送',
    equipment: '天然气管道与法兰',
    operation: '天然气管道巡检与输送',
    stage: '正常运行',
    industry: '燃气生产和供应业',
    deaths: 10,
    injuries: 12,
    loss: 3200,
    direct: '天然气管道法兰垫片老化失效，巡检未及时发现泄漏，天然气在管廊附近积聚，遇点火源发生可燃气体爆炸。',
    indirect: '管道完整性管理和泄漏检测制度缺失；法兰垫片更换超期；防爆区域动火管理不严。',
    prevention: [
      '更换老化法兰垫片并增设可燃气体泄漏在线监测联锁。',
      '建立管道完整性管理、泄漏检测和法兰更换台账。',
      '开展天然气泄漏爆炸风险与巡检专项培训。',
      '配备防静电服、便携式可燃气体检测仪和呼吸防护器具。',
      '完善天然气管道泄漏爆炸应急预案并联合演练。'
    ],
    lec: [3, 6, 100],
    causes: [29, 27, 24, 19, 13, 7],
    workshop: '输配车间',
    team: '巡线班',
    measureStatuses: ['已闭环', '整改中'],
    fiveWhy: [
      '天然气管道法兰垫片老化泄漏，可燃气体积聚后遇点火源爆炸。',
      '法兰垫片更换超期，泄漏巡检未能及时发现。',
      '可燃气体泄漏检测和报警设施未有效覆盖法兰区域。',
      '管道完整性管理和泄漏检测检查缺少复核。',
      '设备完整性管理制度未明确法兰更换周期和防爆区动火控制。'
    ],
    session: {
      method: 'AcciMap',
      hypothesis: '法兰老化泄漏叠加巡检和检测失效，使爆炸性混合气在点火前未被发现。',
      evidence: ['合成演示：管道巡检记录', '合成演示：法兰维护台账', '合成演示：管廊气体检测记录'],
      conclusion: '优先完成法兰更换和泄漏在线监测，收紧防爆区动火审批。'
    }
  },
  {
    id: 9014,
    date: '2025-07-30',
    name: '示例燃气公司天然气管道腐蚀减薄泄漏爆炸事故',
    company: '示例燃气有限公司',
    type: '可燃气体爆炸',
    chemProcess: '天然气输送',
    unitOp: '管道输送',
    equipment: '天然气管道与阴极保护设施',
    operation: '天然气管道输送',
    stage: '正常运行',
    industry: '燃气生产和供应业',
    deaths: 2,
    injuries: 3,
    loss: 640,
    direct: '天然气管道内壁腐蚀减薄导致穿孔泄漏，巡检未及时发现，天然气积聚后遇点火源发生可燃气体爆炸。',
    indirect: '管道完整性管理和阴极保护维护缺失；管道壁厚检测制度未执行；泄漏检测和巡检不到位。',
    prevention: [
      '对腐蚀减薄管段进行更换并恢复阴极保护，增设泄漏监测。',
      '建立管道完整性管理、壁厚检测和阴极保护维护制度。',
      '开展天然气管道巡检和泄漏爆炸风险培训。',
      '配备便携式可燃气体检测仪和防静电工作服。',
      '完善天然气管道泄漏爆炸现场处置方案。'
    ],
    lec: [1, 6, 15],
    causes: [28, 26, 20, 14, 9],
    workshop: '输配车间',
    team: '巡线二班',
    measureStatuses: ['整改中', '待办']
  },
  {
    id: 9015,
    date: '2024-02-22',
    name: '示例热力公司高温蒸汽管道检修脚手架坠落事故',
    company: '示例热力有限公司',
    type: '高处坠落',
    hazardChem: '否',
    chemProcess: '蒸汽供热',
    unitOp: '蒸汽管道检修',
    equipment: '高温蒸汽管道与脚手架',
    operation: '管道检修',
    stage: '停车检修',
    industry: '电力、热力生产和供应业',
    deaths: 1,
    injuries: 2,
    loss: 180,
    direct: '检修人员在高温蒸汽管道检修作业时，脚手架跳板未固定，人员踩空高处坠落。',
    indirect: '脚手架搭设验收制度未执行；作业人员未正确使用安全带；检修作业安全交底不足。',
    prevention: [
      '脚手架搭设后经验收挂牌并固定跳板，增设防护栏杆。',
      '执行高处作业审批和脚手架验收制度。',
      '开展高处作业安全带使用和防坠落专项培训。',
      '配备双钩安全带、防滑鞋和安全帽。',
      '完善高处坠落应急处置方案并组织演练。'
    ],
    lec: [3, 3, 7],
    causes: [29, 24, 15],
    workshop: '检修车间',
    team: '管道检修班',
    measureStatuses: ['待办', '待办']
  },
  {
    id: 9016,
    date: '2023-08-15',
    name: '示例机电公司配电室检修误送电触电事故',
    company: '示例机电有限公司',
    type: '触电',
    hazardChem: '否',
    chemProcess: '供配电运行',
    unitOp: '配电室检修',
    equipment: '配电室与开关柜',
    operation: '配电柜检修',
    stage: '停车检修',
    industry: '电气机械和器材制造业',
    deaths: 1,
    injuries: 0,
    loss: 95,
    direct: '配电室检修期间未执行上锁挂牌，他人误合闸送电，检修人员接触带电母排发生触电。',
    indirect: '停送电作业许可和上锁挂牌制度未执行；配电室钥匙管理混乱；电气作业安全培训不足。',
    prevention: [
      '配置个人锁具和停电验电挂牌装置，改造开关柜防误闭锁。',
      '执行停送电作业许可和上锁挂牌管理制度。',
      '开展电气检修停电验电和触电急救培训。',
      '配备绝缘手套、绝缘鞋和验电器。',
      '完善触电事故现场处置方案并演练。'
    ],
    lec: [1, 3, 7],
    causes: [28, 26, 16],
    workshop: '动力车间',
    team: '电气检修班',
    measureStatuses: ['待办', '待办']
  }
]

export const DEMO_ACCIDENTS = DEMO_SPECS.map(toAccident)

const MEASURE_BASE_TIME = '2026-01-10T08:00:00.000Z'
const MEASURE_CLOSED_TIME = '2026-02-20T10:00:00.000Z'

function isoDateOffset(date, days) {
  const copy = new Date(`${date}T00:00:00.000Z`)
  copy.setUTCDate(copy.getUTCDate() + days)
  return copy.toISOString().slice(0, 10)
}

function withVerifyMethod(status) {
  return status === '已闭环' || status === '已验证' ? '现场复查并核对记录（合成演示）' : ''
}

export const DEMO_MEASURES = DEMO_SPECS.flatMap((spec) => {
  const accident = DEMO_ACCIDENTS.find((item) => item.id === spec.id)
  const statuses = spec.measureStatuses ?? ['待办', '待办']
  return [
    {
      id: `demo-measure-${spec.id}-1`,
      accidentId: String(spec.id),
      measureType: '工程技术',
      content: accident['工程技术措施'],
      responsible: '虚构设备责任人',
      dueDate: isoDateOffset(spec.date, 120),
      verifyMethod: withVerifyMethod(statuses[0]),
      status: statuses[0],
      createdAt: MEASURE_BASE_TIME,
      updatedAt: statuses[0] === '已闭环' ? MEASURE_CLOSED_TIME : MEASURE_BASE_TIME,
      closedAt: statuses[0] === '已闭环' ? MEASURE_CLOSED_TIME : null,
      sourceDomain: 'accident',
      sourceRefId: String(spec.id)
    },
    {
      id: `demo-measure-${spec.id}-2`,
      accidentId: String(spec.id),
      measureType: '管理',
      content: accident['管理措施'],
      responsible: '虚构安全责任人',
      dueDate: isoDateOffset(spec.date, 180),
      verifyMethod: withVerifyMethod(statuses[1] ?? '待办'),
      status: statuses[1] ?? '待办',
      createdAt: MEASURE_BASE_TIME,
      updatedAt: statuses[1] === '已闭环' ? MEASURE_CLOSED_TIME : MEASURE_BASE_TIME,
      closedAt: statuses[1] === '已闭环' ? MEASURE_CLOSED_TIME : null,
      sourceDomain: 'accident',
      sourceRefId: String(spec.id)
    }
  ]
})

export const DEMO_FIVE_WHY = DEMO_SPECS
  .filter((spec) => Array.isArray(spec.fiveWhy) && spec.fiveWhy.length === FIVE_WHY_DEFAULT_QUESTIONS.length)
  .map((spec) => ({
    accidentId: String(spec.id),
    steps: FIVE_WHY_DEFAULT_QUESTIONS.map((question, index) => ({
      order: index + 1,
      question,
      answer: spec.fiveWhy[index]
    })),
    updatedAt: '2026-01-12T09:00:00.000Z'
  }))

export const DEMO_SESSIONS = DEMO_SPECS
  .filter((spec) => spec.session)
  .map((spec) => ({
    id: `demo-session-${spec.id}-1`,
    accidentId: String(spec.id),
    method: spec.session.method,
    hypothesis: spec.session.hypothesis,
    evidence: spec.session.evidence,
    conclusion: spec.session.conclusion,
    createdBy: '合成演示数据集',
    createdAt: '2026-01-12T10:00:00.000Z',
    updatedAt: '2026-01-12T10:00:00.000Z'
  }))

export const DEMO_DATASET = Object.freeze({
  sourceName: DEMO_SOURCE_NAME,
  importedAt: DEMO_IMPORTED_AT,
  notice: DEMO_DATA_NOTICE,
  accidents: DEMO_ACCIDENTS,
  measures: DEMO_MEASURES,
  fiveWhy: DEMO_FIVE_WHY,
  sessions: DEMO_SESSIONS
})
