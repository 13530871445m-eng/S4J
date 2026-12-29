export const SPECIAL_GAS_EQUIPMENT = Object.freeze([
  {
    id: 'gas-cabinet-v1',
    name: '半导体特气柜',
    status: 'candidate',
    references: ['gb-50646-2020', 'semi-s2', 'gb-t-50493-2019', 'cga-g13', 'iec-61511'],
    barrierIds: ['detector-v1', 'shutdown-v1', 'exhaust-v1'],
    geometry: { cabinetVolumeM3: 1.2, roomVolumeM3: 80 },
    components: [
      {
        id: 'pigtail-vcr-joint',
        name: '盘管与 VCR 金属垫片接头',
        function: '保持气瓶出口至供气面板之间的高纯气密连接',
        failureMode: 'connection leak',
        causes: ['换瓶后垫片划伤或未紧固', '微振动与热循环导致密封松弛', '换瓶前未通过氦质谱检漏门禁'],
        localEffect: '高压特气自盘管或 VCR 接头处持续泄漏进入气柜',
        systemEffect: '柜内浓度快速攀升，排风不足时可能外逸至厂房或引发自燃/毒害',
        detection: '气柜排风口气体探测器监测及换瓶保压/氦检漏门禁',
        barriers: ['detector-v1', 'shutdown-v1', 'exhaust-v1'],
        severity: 8,
        occurrence: 4,
        detectability: 3,
        evidenceRefs: ['gb-50646-2020', 'semi-s2']
      },
      {
        id: 'regulator-rfo',
        name: '减压阀与限流孔板 (RFO)',
        function: '将钢瓶高压降至工艺压力并在断管时被动限制最大泄放流量',
        failureMode: 'regulator or RFO failure',
        causes: ['减压阀膜片老化或阀座磨损内漏', '维护或换瓶遗漏/错装大孔径限流孔板 (RFO)'],
        localEffect: '下游管路超压或断管瞬间泄放流量击穿设计限流值',
        systemEffect: '泄漏源项质量流率激增，超出气柜排风稀释能力',
        detection: '上下游压力传感器、过流开关 (EFS) 与排风口浓度监测',
        barriers: ['detector-v1', 'shutdown-v1', 'exhaust-v1'],
        severity: 8,
        occurrence: 3,
        detectability: 4,
        evidenceRefs: ['gb-50646-2020', 'cga-g13']
      },
      {
        id: 'esd-shutdown-valve',
        name: '气动紧急切断阀 (ESD/ESV)',
        function: '联锁动作、失电或失仪用气时自动常闭切断气源',
        failureMode: 'shutdown unavailable',
        causes: ['气动执行器卡涩或弹簧失效', '电磁阀/仪用气源 (CDA) 共因失效', '联锁逻辑被旁路'],
        localEffect: '收到切源指令后无法及时关闭或阀座关闭不严',
        systemEffect: '泄漏持续至钢瓶放空，显著延长高浓度暴露时间窗',
        detection: '阀位回讯开关、联锁自检与定期行程测试',
        barriers: ['shutdown-v1', 'exhaust-v1'],
        severity: 9,
        occurrence: 2,
        detectability: 4,
        evidenceRefs: ['gb-50646-2020', 'iec-61511']
      },
      {
        id: 'gas-detector',
        name: '气体探测器 (GDS)',
        function: '实时监测气柜排风口/柜内特气浓度并输出一二级报警及切源联锁信号',
        failureMode: 'late detection',
        causes: ['传感元件漂移或中毒未按期标定', '采样管路堵塞导致 T90 传输延迟增大', '报警阈值设置过高'],
        localEffect: '泄漏后未能及时检出或延迟发出报警与联锁信号',
        systemEffect: '切断阀关闭滞后，柜内与厂房浓度跨越急性毒理或燃爆阈值',
        detection: '探测器故障自诊断、零点/量程定期校准与采样流量开关',
        barriers: ['detector-v1', 'shutdown-v1'],
        severity: 8,
        occurrence: 3,
        detectability: 5,
        evidenceRefs: ['gb-t-50493-2019', 'iec-61511']
      },
      {
        id: 'local-exhaust-lev',
        name: '局部排风系统 (LEV)',
        function: '维持气柜负压、高换气次数与操作面风速，稀释并将泄漏气体导向尾气处理系统',
        failureMode: 'exhaust loss',
        causes: ['排风机跳闸或风阀误关', '风管堵塞/腐蚀穿孔', '尾气洗涤塔阻力异常升高'],
        localEffect: '气柜负压丧失、换气次数下降，柜内气体积聚',
        systemEffect: '泄漏气体经柜门缝隙外逸至洁净室/厂房并导致柜内达燃爆或剧毒浓度',
        detection: '单柜负压差开关、风速变送器与排风联锁监测',
        barriers: ['exhaust-v1', 'shutdown-v1'],
        severity: 8,
        occurrence: 3,
        detectability: 2,
        evidenceRefs: ['gb-50646-2020', 'semi-s2']
      }
    ],
    hazopRules: [
      {
        parameter: 'pressure',
        guidewords: ['more', 'less'],
        causes: ['减压阀失效内漏导致下游超压', '钢瓶余量不足或上游阀节流导致供气欠压'],
        consequences: ['下游 VCR 接头或膜片超压破裂泄漏', '负压倒吸空气/湿气引发自燃或副产物堵塞'],
        safeguards: ['detector-v1', 'shutdown-v1', 'exhaust-v1'],
        sourceRef: 'gb-50646-2020',
        sourceLocator: 'GB 50646-2020 供气面板减压、过流保护与压力监测要求（待人工核对原件）',
        evidenceRefs: ['gb-50646-2020', 'cga-g13'],
        verificationStatus: 'candidate'
      },
      {
        parameter: 'flow',
        guidewords: ['more', 'none', 'reverse'],
        causes: ['下游管路破损或 RFO 失效引发过流', 'ESD 误关或管路堵塞致断流', '吹扫止回阀失效引发工艺气/氧化剂倒灌'],
        consequences: ['大规模特气释放超出排风稀释上限', '非计划停机与吹扫异常', '钢瓶/面板内氧化剂倒灌引发爆燃风险'],
        safeguards: ['shutdown-v1', 'detector-v1', 'exhaust-v1'],
        sourceRef: 'cga-g13',
        sourceLocator: 'ANSI/CGA G-13 & GB 50646-2020 限流孔板、过流开关与独立吹扫止回阀要求（待人工核对原件）',
        evidenceRefs: ['cga-g13', 'gb-50646-2020'],
        verificationStatus: 'candidate'
      },
      {
        parameter: 'concentration',
        guidewords: ['more'],
        causes: ['VCR 接头微漏或盘管密封失效', '探测器响应延迟或阈值偏高'],
        consequences: ['柜内或室内浓度跨越 OEL/AEGL/IDLH/LEL 阈值，引发中毒或自燃爆燃'],
        safeguards: ['detector-v1', 'shutdown-v1', 'exhaust-v1'],
        sourceRef: 'gb-t-50493-2019',
        sourceLocator: 'GB/T 50493-2019 气体检测一二级报警与联锁切源要求（待人工核对原件）',
        evidenceRefs: ['gb-t-50493-2019', 'iec-61511'],
        verificationStatus: 'candidate'
      },
      {
        parameter: 'ventilation',
        guidewords: ['less', 'none'],
        causes: ['局部排风机故障、风阀关闭或尾气系统压损过大'],
        consequences: ['气柜丧失负压与稀释能力，泄漏特气积聚并外逸至厂房'],
        safeguards: ['exhaust-v1', 'shutdown-v1', 'detector-v1'],
        sourceRef: 'semi-s2',
        sourceLocator: 'SEMI S2 & GB 50646-2020 特气柜局部排风负压与风速联锁要求（待人工核对原件）',
        evidenceRefs: ['semi-s2', 'gb-50646-2020'],
        verificationStatus: 'candidate'
      }
    ]
  },
  {
    id: 'vmb-v1',
    name: '阀门分配箱 (VMB)',
    status: 'candidate',
    references: ['gb-50646-2020', 'semi-s2', 'gb-t-50493-2019', 'iec-61511'],
    barrierIds: ['detector-v1', 'shutdown-v1', 'exhaust-v1'],
    geometry: { cabinetVolumeM3: 0.8, roomVolumeM3: 80 },
    components: [
      {
        id: 'vmb-isolation-valve',
        name: 'VMB 隔离阀组',
        function: '按工艺支路隔离特气并在泄漏时切断上游',
        failureMode: 'isolation unavailable',
        causes: ['阀位卡涩', '执行器失气', '联锁旁路'],
        localEffect: '支路无法隔离，泄漏持续进入阀箱',
        systemEffect: '阀箱与下游工艺区浓度升高',
        detection: '阀位回讯与阀箱气体探测',
        barriers: ['shutdown-v1', 'detector-v1'],
        severity: 8,
        occurrence: 3,
        detectability: 4,
        evidenceRefs: ['gb-50646-2020', 'iec-61511']
      },
      {
        id: 'vmb-fitting-leak',
        name: 'VMB 接头与支管',
        function: '保持多支路高纯气密分配',
        failureMode: 'connection leak',
        causes: ['垫片损伤', '支管振动疲劳'],
        localEffect: '阀箱内持续泄漏',
        systemEffect: '排风不足时外逸至厂房',
        detection: '阀箱排风口探测器',
        barriers: ['detector-v1', 'exhaust-v1', 'shutdown-v1'],
        severity: 8,
        occurrence: 4,
        detectability: 3,
        evidenceRefs: ['gb-50646-2020', 'semi-s2']
      },
      {
        id: 'vmb-exhaust',
        name: 'VMB 局部排风',
        function: '维持阀箱负压并将泄漏气体导向尾气系统',
        failureMode: 'exhaust loss',
        causes: ['排风机故障', '风阀误关'],
        localEffect: '阀箱负压丧失',
        systemEffect: '泄漏气体外逸',
        detection: '负压差开关与风速监测',
        barriers: ['exhaust-v1', 'shutdown-v1'],
        severity: 8,
        occurrence: 3,
        detectability: 2,
        evidenceRefs: ['gb-50646-2020', 'semi-s2']
      }
    ],
    hazopRules: [
      {
        parameter: 'flow',
        guidewords: ['more', 'none'],
        causes: ['支管破裂过流', '隔离阀误关断流'],
        consequences: ['阀箱浓度升高或工艺断气'],
        safeguards: ['detector-v1', 'shutdown-v1', 'exhaust-v1'],
        sourceRef: 'gb-50646-2020',
        sourceLocator: 'GB 50646-2020 阀箱隔离与过流保护（待人工核对原件）',
        evidenceRefs: ['gb-50646-2020'],
        verificationStatus: 'candidate'
      },
      {
        parameter: 'concentration',
        guidewords: ['more'],
        causes: ['接头泄漏或探测延迟'],
        consequences: ['阀箱或厂房浓度越阈'],
        safeguards: ['detector-v1', 'shutdown-v1'],
        sourceRef: 'gb-t-50493-2019',
        sourceLocator: 'GB/T 50493-2019 探测报警与联锁（待人工核对原件）',
        evidenceRefs: ['gb-t-50493-2019'],
        verificationStatus: 'candidate'
      }
    ]
  },
  {
    id: 'scrubber-v1',
    name: '尾气洗涤塔 (Scrubber)',
    status: 'candidate',
    references: ['gb-50646-2020', 'semi-s2', 'nfpa-318'],
    barrierIds: ['exhaust-v1', 'detector-v1', 'shutdown-v1'],
    geometry: { cabinetVolumeM3: 2.4, roomVolumeM3: 80 },
    components: [
      {
        id: 'scrubber-packing',
        name: '洗涤填料与喷淋',
        function: '吸收或分解尾气中的毒性/腐蚀性组分',
        failureMode: 'removal efficiency loss',
        causes: ['喷淋中断', '填料堵塞', '药剂耗尽'],
        localEffect: '出口浓度升高',
        systemEffect: '未处理尾气排入排气筒',
        detection: '出口探测与药剂液位监测',
        barriers: ['exhaust-v1', 'detector-v1'],
        severity: 8,
        occurrence: 3,
        detectability: 3,
        evidenceRefs: ['semi-s2', 'gb-50646-2020']
      },
      {
        id: 'scrubber-fan',
        name: '洗涤塔引风机',
        function: '维持上游气柜/阀箱负压并输送尾气',
        failureMode: 'exhaust loss',
        causes: ['风机跳闸', '皮带断裂'],
        localEffect: '上游负压丧失',
        systemEffect: '泄漏气体无法导向洗涤塔',
        detection: '风压与电流监测',
        barriers: ['exhaust-v1', 'shutdown-v1'],
        severity: 8,
        occurrence: 3,
        detectability: 2,
        evidenceRefs: ['gb-50646-2020', 'nfpa-318']
      },
      {
        id: 'scrubber-bypass',
        name: '旁路与切断联锁',
        function: '洗涤塔失效时切断上游供气并禁止旁路直排',
        failureMode: 'bypass open',
        causes: ['旁路阀误开', '联锁未投用'],
        localEffect: '尾气未经处理排放',
        systemEffect: '厂界或屋面排放超标风险',
        detection: '旁路阀位与出口浓度',
        barriers: ['shutdown-v1', 'detector-v1'],
        severity: 9,
        occurrence: 2,
        detectability: 3,
        evidenceRefs: ['semi-s2', 'iec-61511']
      }
    ],
    hazopRules: [
      {
        parameter: 'concentration',
        guidewords: ['more'],
        causes: ['喷淋失效或旁路打开'],
        consequences: ['出口毒性或腐蚀性气体浓度升高'],
        safeguards: ['detector-v1', 'shutdown-v1', 'exhaust-v1'],
        sourceRef: 'semi-s2',
        sourceLocator: 'SEMI S2 尾气处理失效联锁（待人工核对原件）',
        evidenceRefs: ['semi-s2'],
        verificationStatus: 'candidate'
      },
      {
        parameter: 'ventilation',
        guidewords: ['less', 'none'],
        causes: ['引风机故障'],
        consequences: ['上游设备丧失负压'],
        safeguards: ['exhaust-v1', 'shutdown-v1'],
        sourceRef: 'gb-50646-2020',
        sourceLocator: 'GB 50646-2020 尾气系统与局部排风联锁（待人工核对原件）',
        evidenceRefs: ['gb-50646-2020'],
        verificationStatus: 'candidate'
      }
    ]
  }
])
