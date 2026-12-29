const DOMAIN_TERMS = Object.freeze([
  '硅烷', '氢气', '氯气', '磷烷', '砷烷', '氨气', '三氟化氮', '笑气', '一氧化二氮',
  '特气', '气柜', '气瓶', '钢瓶', '盘管', '减压阀', '限流孔板', '接头', '垫片',
  '探测器', '联锁', '切断阀', '紧急切断', '排风', '尾气', '洗涤塔', '吸附筒',
  '泄漏', '微漏', '爆燃', '自燃', '中毒', '窒息', '腐蚀', '置换', '吹扫',
  '换瓶', '检漏', '氦检', '保压', '阀门', '管道', '法兰', '软管', '卡套',
  '储罐', '反应釜', '换热器', '压缩机', '泵', '塔器', '锅炉', '管道泄漏',
  '安全阀', '爆破片', '止回阀', '调节阀', '球阀', '针阀', '隔膜阀',
  '可燃气体', '有毒气体', '惰性气体', '保护气', '吹扫气', '工艺气体',
  '半导体', '晶圆', '扩散', '刻蚀', '沉积', '外延', '离子注入',
  '厂房', '洁净室', '气瓶柜', '阀门箱', '工艺真空', '尾气处理',
  'SiH4', 'H2', 'Cl2', 'PH3', 'AsH3', 'NH3', 'NF3', 'N2O', 'HCl', 'WF6',
  'VCR', 'RFO', 'ESD', 'PLC', 'SIS', 'HAZOP', 'FMEA', 'LOPA', 'SIL',
  'LEL', 'UEL', 'IDLH', 'AEGL', 'REL', 'TWA', 'ppm',
  '超压', '负压', '超温', '超流量', '密封失效', '垫片老化', '阀座磨损',
  '误操作', '违规动火', '未置换', '未隔离', '监护缺失', '联锁旁路',
  '电气火灾', '静电', '雷击', '冷却失效', '搅拌失效', '仪表失灵',
  '甲醇', '乙醇', '苯', '甲苯', '二甲苯', '丙酮', '乙烯', '丙烯', '丁二烯', '乙炔',
  '甲烷', '丙烷', '液化气', '天然气', '一氧化碳', '二氧化碳', '硫化氢', '二氧化硫',
  '氮氧化物', '光气', '环氧乙烷', '氯乙烯', '丙烯腈', '甲醛', '苯酚', '苯胺',
  '硝酸', '硫酸', '盐酸', '氢氟酸', '烧碱', '液氨', '液氯', '液氧', '液氮', '液氩',
  '双氧水', '高锰酸钾', '硝酸铵', '硝化棉', '黑火药', '乳化炸药',
  '硝化', '氯化', '氟化', '磺化', '烷基化', '加氢', '氧化', '裂解', '聚合', '精馏',
  '吸收', '萃取', '干燥', '结晶', '蒸发', '冷凝', '过滤', '离心', '包装', '灌装',
  '倒罐', '切水', '取样', '动火', '受限空间', '高处作业', '临时用电', '盲板抽堵',
  '吊装', '断路', '动土', '检维修', '开车', '停车', '紧急停车', '正常运行',
  '进料', '出料', '升温', '降温', '升压', '泄压', '倒料', '投料', '卸料',
  '反应失控', '暴聚', '冲料', '溢料', '喷料', '倒流', '串料', '憋压',
  '垫片泄漏', '法兰泄漏', '焊缝开裂', '管道腐蚀', '壁厚减薄', '疲劳断裂',
  '密封圈', '机械密封', '填料函', '视镜', '人孔', '排污阀', '呼吸阀',
  '氮封', '水封', '阻火器', '静电接地', '可燃报警', '有毒报警', '火焰探测',
  '雨淋阀', '泡沫系统', '消防水', '喷淋', '洗眼器', '正压式呼吸器',
  '重大危险源', '重点监管', '两重点一重大', '特殊作业', '作业票',
  '变更管理', '工艺危害', '风险矩阵', '保护层', '独立保护层', '安全仪表',
  '基本过程控制', '报警管理', '旁路管理', '联锁投用', '联锁摘除',
  '气瓶检验', '瓶阀', '瓶帽', '防倾倒', '分区存放', '禁忌物料',
  '氧化剂', '还原剂', '遇湿易燃', '自燃物品', '腐蚀品', '毒害品',
  '压缩气体', '液化气体', '溶解气体', '低温液体', '混合气体',
  '质量流量计', '压力变送器', '温度变送器', '液位计', '调节回路',
  '紧急泄放', '火炬', '放空', '收集罐', '事故池', '围堰', '防火堤',
  '通风橱', '局部排风', '全面通风', '事故通风', '补风',
  '个体防护', '防化服', '防毒面具', '防护眼镜', '防护手套',
  '应急预案', '现场处置', '疏散', '警戒', '洗消', '医疗救护',
  '事故调查', '直接原因', '间接原因', '管理缺陷', '培训不足',
  '违章指挥', '违章作业', '劳动纪律', '交接班', '巡回检查',
  '动火分析', '气体检测', '氧含量', '有毒浓度', '可燃浓度',
  '吹扫合格', '置换合格', '隔离确认', '能量隔离', '上锁挂牌',
  '承包商', '外委施工', '交叉作业', '夜间作业', '节假日',
  '高温', '低温', '潮湿', '粉尘', '噪声', '辐射',
  '锅炉爆炸', '压力容器', '压力管道', '气瓶爆炸', '粉尘爆炸',
  '蒸气云', '喷射火', '池火', '闪火', '沸溢', '喷溅',
  '中毒窒息', '化学灼伤', '灼烫', '高处坠落', '物体打击',
  '机械伤害', '触电', '淹溺', '坍塌', '车辆伤害',
  '硅片', '光刻', '薄膜', '清洗', 'CMP', 'CVD', 'PVD', 'ALD',
  '工艺腔', '真空泵', '尾气燃烧', 'Point-of-use', 'POU', 'BSGS',
  '大宗气体', '电子特气', '高纯气体', '载气', '掺杂气', '外延气',
  '三氯化硼', '三氟化硼', '四氟化碳', '六氟乙烷', '八氟环丁烷',
  '二氯硅烷', '三氯氢硅', '四氯化硅', '磷烷混氢', '砷烷混氢',
  '氟气', '氟化氢', '溴化氢', '氯化氢', '锗烷', '乙硼烷',
  '氦气', '氖气', '氩气', '氪气', '氙气', '氘气',
  '气瓶柜门', '强制排风', '负压监测', '风速开关', '压差开关',
  '双瓶切换', '自动切换', '手动切换', '吹扫盘', '工艺盘',
  '同轴管', '套管', '二次密封', '泄漏检测口', '呼吸阀组',
  '紧急按钮', '声光报警', '就地显示', '远程切断', '控制室',
  '气体侦测', '采样泵', '电化学探头', '催化燃烧', '红外探测',
  'PID', 'TCD', '质谱', '露点', '颗粒物', '水分', '氧含量分析',
  '特气间', '气瓶间', '分配阀箱', '工艺阀门箱', '尾气柜',
  'scrubber', 'burnbox', 'wet scrubber', 'dry scrubber', 'thermal oxidizer'
])

const SORTED_TERMS = [...DOMAIN_TERMS].sort((left, right) => right.length - left.length || left.localeCompare(right, 'zh-Hans-CN'))

function buildTermTrie(terms) {
  const root = { children: new Map(), term: null }
  for (const term of terms) {
    let node = root
    const lower = term.toLowerCase()
    for (const char of lower) {
      if (!node.children.has(char)) node.children.set(char, { children: new Map(), term: null })
      node = node.children.get(char)
    }
    if (!node.term || term.length > node.term.length) node.term = term
  }
  return root
}

const TERM_TRIE = buildTermTrie(SORTED_TERMS)

function matchDomainTerm(source, index) {
  let node = TERM_TRIE
  let matched = null
  for (let cursor = index; cursor < source.length; cursor += 1) {
    node = node.children.get(source[cursor].toLowerCase())
    if (!node) break
    if (node.term) matched = node.term
  }
  return matched
}

export function tokenizeChemicalDomain(text = '') {
  const source = String(text || '')
  const tokens = []
  let index = 0
  while (index < source.length) {
    const matched = matchDomainTerm(source, index)
    if (matched) {
      tokens.push(matched)
      index += matched.length
      continue
    }
    const char = source[index]
    if (/[\u4e00-\u9fa5]/.test(char)) {
      const next = source[index + 1]
      if (next && /[\u4e00-\u9fa5]/.test(next)) tokens.push(char + next)
      else tokens.push(char)
      index += 1
      continue
    }
    const latin = source.slice(index).match(/^[A-Za-z][A-Za-z0-9_-]+|^\d+(?:\.\d+)?/)
    if (latin) {
      tokens.push(latin[0])
      index += latin[0].length
      continue
    }
    index += 1
  }
  return tokens
}

export function domainLexiconSize() {
  return DOMAIN_TERMS.length
}

export { DOMAIN_TERMS }
