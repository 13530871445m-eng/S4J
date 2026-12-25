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
  }
])
