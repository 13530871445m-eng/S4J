export const SPECIAL_GAS_MATERIALS = Object.freeze([
  {
    id: 'silane-v1',
    name: '硅烷',
    formula: 'SiH4',
    cas: '7803-62-5',
    status: 'candidate',
    references: ['nist-silane', 'niosh-npg', 'epa-aegl-tsds', 'gb-t-50493-2019', 'cga-g13', 'nfpa-silane'],
    properties: {
      molarMassKgMol: 0.03212,
      gamma: 1.31,
      pyrophoric: true,
      flammability: { lowerVolumeFraction: 0.014, upperVolumeFraction: 0.99 },
      exposure: {
        relTwaPpm: 5,
        idlhPpm: null,
        idlhNote: 'NIOSH 未设定硅烷 IDLH，严禁虚填'
      },
      // 仅声明有来源定位的 60 min 值；缺失时长在模型中按更长时长保守替代，严禁虚填。
      aeglTables: {
        aegl1: { 60: 100 },
        aegl2: { 60: 130 },
        aegl3: { 60: 270 }
      },
      thresholdReferences: [
        {
          id: 'silane-rel-twa',
          label: '硅烷 NIOSH REL-TWA / 低限探测基准 (5 ppm)',
          valuePpm: 5,
          sourceRef: 'niosh-npg',
          sourceLocator: 'NIOSH Pocket Guide: Silane (CAS 7803-62-5), REL-TWA 5 ppm (IDLH: Not Determined)',
          verificationStatus: 'candidate'
        },
        {
          id: 'silane-aegl-1-60m',
          label: '硅烷 EPA AEGL-1 (60 min, 100 ppm)',
          valuePpm: 100,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Silane (CAS 7803-62-5), AEGL-1 60 min',
          verificationStatus: 'candidate'
        },
        {
          id: 'silane-aegl-2-60m',
          label: '硅烷 EPA AEGL-2 (60 min, 130 ppm)',
          valuePpm: 130,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Silane (CAS 7803-62-5), AEGL-2 60 min',
          verificationStatus: 'candidate'
        },
        {
          id: 'silane-aegl-3-60m',
          label: '硅烷 EPA AEGL-3 (60 min, 270 ppm)',
          valuePpm: 270,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Silane (CAS 7803-62-5), AEGL-3 60 min',
          verificationStatus: 'candidate'
        },
        {
          id: 'silane-25pct-lel',
          label: '硅烷 25% LEL 一级可燃报警基准 (3500 ppm)',
          valuePpm: 3500,
          sourceRef: 'gb-t-50493-2019',
          sourceLocator: 'GB/T 50493-2019 可燃气体一级报警 25% LEL（SiH4 LFL 1.4% vol，待人工核对原件）',
          verificationStatus: 'candidate'
        },
        {
          id: 'silane-lfl',
          label: '硅烷燃烧下限 LFL (14000 ppm)',
          valuePpm: 14000,
          sourceRef: 'cga-g13',
          sourceLocator: 'ANSI/CGA G-13: Silane LFL 1.4% vol (14000 ppm, 待人工核对原件)',
          verificationStatus: 'candidate'
        }
      ]
    }
  },
  {
    id: 'hydrogen-v1',
    name: '氢气',
    formula: 'H2',
    cas: '1333-74-0',
    status: 'candidate',
    references: ['nist-h2', 'gb-t-50493-2019', 'osha-hydrogen', 'gb-50646-2020'],
    properties: {
      molarMassKgMol: 0.002016,
      gamma: 1.4,
      pyrophoric: false,
      flammability: { lowerVolumeFraction: 0.04, upperVolumeFraction: 0.75 },
      thresholdReferences: [
        {
          id: 'hydrogen-25pct-lel',
          label: '氢气 25% LEL 一级报警基准 (10000 ppm)',
          valuePpm: 10000,
          sourceRef: 'gb-t-50493-2019',
          sourceLocator: 'GB/T 50493-2019 可燃气体一级报警 25% LEL（H2 LFL 4.0% vol，待人工核对原件）',
          verificationStatus: 'candidate'
        },
        {
          id: 'hydrogen-50pct-lel',
          label: '氢气 50% LEL 二级联锁报警基准 (20000 ppm)',
          valuePpm: 20000,
          sourceRef: 'gb-t-50493-2019',
          sourceLocator: 'GB/T 50493-2019 可燃气体二级联锁报警 50% LEL（H2 LFL 4.0% vol，待人工核对原件）',
          verificationStatus: 'candidate'
        },
        {
          id: 'hydrogen-lfl',
          label: '氢气燃烧下限 LFL (40000 ppm)',
          valuePpm: 40000,
          sourceRef: 'osha-hydrogen',
          sourceLocator: 'OSHA 29 CFR 1910.103 / NIST: Hydrogen LFL 4.0% vol (40000 ppm)',
          verificationStatus: 'candidate'
        }
      ]
    }
  },
  {
    id: 'chlorine-v1',
    name: '氯气',
    formula: 'Cl2',
    cas: '7782-50-5',
    status: 'candidate',
    references: ['nist-chlorine', 'gbz-2-1-2019', 'epa-aegl-tsds', 'niosh-npg', 'aiha-chlorine'],
    properties: {
      molarMassKgMol: 0.0709,
      gamma: 1.34,
      pyrophoric: false,
      exposure: { referencePpm: 0.5, macPpm: 0.34, idlhPpm: 10 },
      // 仅声明有来源定位的 60 min 值；缺失时长在模型中按更长时长保守替代，严禁虚填。
      aeglTables: {
        aegl1: { 60: 0.5 },
        aegl2: { 60: 2 },
        aegl3: { 60: 20 }
      },
      thresholdReferences: [
        {
          id: 'chlorine-mac',
          label: '氯气 GBZ 2.1 MAC 职业接触限值 (0.34 ppm)',
          valuePpm: 0.34,
          sourceRef: 'gbz-2-1-2019',
          sourceLocator: 'GBZ 2.1-2019 表1 氯气 MAC 1 mg/m3 (约 0.34 ppm，待人工核对原件)',
          verificationStatus: 'candidate'
        },
        {
          id: 'chlorine-aegl-1-60m',
          label: '氯气 EPA AEGL-1 (60 min, 0.5 ppm)',
          valuePpm: 0.5,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Chlorine (CAS 7782-50-5), AEGL-1 60 min',
          verificationStatus: 'candidate'
        },
        {
          id: 'chlorine-osha-pel-c',
          label: '氯气 OSHA PEL Ceiling (1 ppm)',
          valuePpm: 1,
          sourceRef: 'niosh-npg',
          sourceLocator: 'NIOSH Pocket Guide / OSHA 29 CFR 1910.1000: Chlorine PEL-C 1 ppm',
          verificationStatus: 'candidate'
        },
        {
          id: 'chlorine-aegl-2-60m',
          label: '氯气 EPA AEGL-2 (60 min, 2 ppm)',
          valuePpm: 2,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Chlorine (CAS 7782-50-5), AEGL-2 60 min',
          verificationStatus: 'candidate'
        },
        {
          id: 'chlorine-idlh',
          label: '氯气 NIOSH IDLH (10 ppm)',
          valuePpm: 10,
          sourceRef: 'niosh-npg',
          sourceLocator: 'NIOSH IDLH Table: Chlorine (CAS 7782-50-5), IDLH 10 ppm',
          verificationStatus: 'candidate'
        },
        {
          id: 'chlorine-aegl-3-60m',
          label: '氯气 EPA AEGL-3 (60 min, 20 ppm)',
          valuePpm: 20,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Chlorine (CAS 7782-50-5), AEGL-3 60 min',
          verificationStatus: 'candidate'
        }
      ]
    }
  },
  {
    id: 'phosphine-v1',
    name: '磷烷',
    formula: 'PH3',
    cas: '7803-51-2',
    status: 'candidate',
    references: ['nist-phosphine', 'niosh-npg', 'epa-aegl-tsds', 'gb-t-50493-2019', 'gb-50646-2020', 'tno-probit'],
    properties: {
      molarMassKgMol: 0.033997,
      gamma: 1.28,
      pyrophoric: true,
      storagePhase: 'liquefied',
      boilingPointK: 185.4,
      liquidDensityKgM3: 746,
      liquidHeatCapacityJKgK: 2100,
      heatOfVaporizationJKg: 429000,
      flammability: { lowerVolumeFraction: 0.018, upperVolumeFraction: 0.98 },
      exposure: { aegl1: 'NR', idlhPpm: 50 },
      aeglTables: {
        aegl1: { 10: 'NR', 30: 'NR', 60: 'NR', 240: 'NR', 480: 'NR' },
        aegl2: { 10: 4.0, 30: 4.0, 60: 2.0, 240: 0.5, 480: 0.25 },
        aegl3: { 10: 7.2, 30: 7.2, 60: 3.6, 240: 0.9, 480: 0.45 }
      },
      thresholdReferences: [
        {
          id: 'phosphine-aegl-1',
          label: '磷烷 EPA AEGL-1 = NR（不得虚填数值）',
          valuePpm: null,
          notRecommended: true,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Phosphine (CAS 7803-51-2), AEGL-1 NR for all durations',
          verificationStatus: 'candidate'
        },
        {
          id: 'phosphine-aegl-2-60m',
          label: '磷烷 EPA AEGL-2 (60 min, 2.0 ppm)',
          valuePpm: 2.0,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Phosphine (CAS 7803-51-2), AEGL-2 60 min',
          verificationStatus: 'candidate'
        },
        {
          id: 'phosphine-aegl-3-60m',
          label: '磷烷 EPA AEGL-3 (60 min, 3.6 ppm)',
          valuePpm: 3.6,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Phosphine (CAS 7803-51-2), AEGL-3 60 min',
          verificationStatus: 'candidate'
        },
        {
          id: 'phosphine-idlh',
          label: '磷烷 NIOSH IDLH (50 ppm)',
          valuePpm: 50,
          sourceRef: 'niosh-npg',
          sourceLocator: 'NIOSH IDLH Table: Phosphine (CAS 7803-51-2)',
          verificationStatus: 'candidate'
        }
      ]
    }
  },
  {
    id: 'arsine-v1',
    name: '砷烷',
    formula: 'AsH3',
    cas: '7784-42-1',
    status: 'candidate',
    references: ['nist-arsine', 'niosh-npg', 'epa-aegl-tsds', 'gb-t-50493-2019', 'gb-50646-2020', 'tno-probit'],
    properties: {
      molarMassKgMol: 0.077945,
      gamma: 1.28,
      pyrophoric: false,
      storagePhase: 'liquefied',
      boilingPointK: 210.7,
      liquidDensityKgM3: 1634,
      liquidHeatCapacityJKgK: 1160,
      heatOfVaporizationJKg: 214000,
      exposure: { aegl1: 'NR', idlhPpm: 3 },
      aeglTables: {
        aegl1: { 10: 'NR', 30: 'NR', 60: 'NR', 240: 'NR', 480: 'NR' },
        aegl2: { 10: 0.30, 30: 0.21, 60: 0.17, 240: 0.040, 480: 0.020 },
        aegl3: { 10: 0.91, 30: 0.63, 60: 0.50, 240: 0.13, 480: 0.060 }
      },
      thresholdReferences: [
        {
          id: 'arsine-aegl-1',
          label: '砷烷 EPA AEGL-1 = NR（不得虚填数值）',
          valuePpm: null,
          notRecommended: true,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Arsine (CAS 7784-42-1), AEGL-1 NR for all durations',
          verificationStatus: 'candidate'
        },
        {
          id: 'arsine-aegl-2-60m',
          label: '砷烷 EPA AEGL-2 (60 min, 0.17 ppm)',
          valuePpm: 0.17,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Arsine (CAS 7784-42-1), AEGL-2 60 min',
          verificationStatus: 'candidate'
        },
        {
          id: 'arsine-aegl-3-60m',
          label: '砷烷 EPA AEGL-3 (60 min, 0.50 ppm)',
          valuePpm: 0.50,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Arsine (CAS 7784-42-1), AEGL-3 60 min',
          verificationStatus: 'candidate'
        },
        {
          id: 'arsine-idlh',
          label: '砷烷 NIOSH IDLH (3 ppm)',
          valuePpm: 3,
          sourceRef: 'niosh-npg',
          sourceLocator: 'NIOSH IDLH Table: Arsine (CAS 7784-42-1)',
          verificationStatus: 'candidate'
        }
      ]
    }
  },
  {
    id: 'ammonia-v1',
    name: '氨气',
    formula: 'NH3',
    cas: '7664-41-7',
    status: 'candidate',
    references: ['nist-ammonia', 'niosh-npg', 'epa-aegl-tsds', 'gb-t-50493-2019', 'gb-50646-2020', 'tno-probit'],
    properties: {
      molarMassKgMol: 0.017031,
      gamma: 1.31,
      pyrophoric: false,
      storagePhase: 'liquefied',
      boilingPointK: 239.8,
      liquidDensityKgM3: 682,
      liquidHeatCapacityJKgK: 4700,
      heatOfVaporizationJKg: 1371000,
      flammability: { lowerVolumeFraction: 0.15, upperVolumeFraction: 0.28 },
      exposure: { aegl1: 30, idlhPpm: 300 },
      aeglTables: {
        aegl1: { 10: 30, 30: 30, 60: 30, 240: 30, 480: 30 },
        aegl2: { 10: 220, 30: 220, 60: 160, 240: 110, 480: 110 },
        aegl3: { 10: 2700, 30: 1600, 60: 1100, 240: 550, 480: 390 }
      },
      thresholdReferences: [
        {
          id: 'ammonia-aegl-1-60m',
          label: '氨气 EPA AEGL-1 (60 min, 30 ppm)',
          valuePpm: 30,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Ammonia (CAS 7664-41-7), AEGL-1 60 min',
          verificationStatus: 'candidate'
        },
        {
          id: 'ammonia-aegl-2-60m',
          label: '氨气 EPA AEGL-2 (60 min, 160 ppm)',
          valuePpm: 160,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Ammonia (CAS 7664-41-7), AEGL-2 60 min',
          verificationStatus: 'candidate'
        },
        {
          id: 'ammonia-idlh',
          label: '氨气 NIOSH IDLH (300 ppm)',
          valuePpm: 300,
          sourceRef: 'niosh-npg',
          sourceLocator: 'NIOSH IDLH Table: Ammonia (CAS 7664-41-7)',
          verificationStatus: 'candidate'
        },
        {
          id: 'ammonia-aegl-3-60m',
          label: '氨气 EPA AEGL-3 (60 min, 1100 ppm)',
          valuePpm: 1100,
          sourceRef: 'epa-aegl-tsds',
          sourceLocator: 'US EPA AEGLs: Ammonia (CAS 7664-41-7), AEGL-3 60 min',
          verificationStatus: 'candidate'
        }
      ]
    }
  }
])
