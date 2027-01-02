export const SPECIAL_GAS_MODELS = Object.freeze([
  { id: 'special-gas-release', version: '2.0.0', task: 'release (steady / transient / two-phase flash)', releaseStatus: 'research', references: ['tno-probit'] },
  { id: 'special-gas-concentration', version: '2.0.0', task: 'concentration (two-zone RK4 with interlock voting)', releaseStatus: 'research', references: [] },
  { id: 'special-gas-consequence', version: '2.0.0', task: 'consequence (thresholds / AEGL windows / time-integrated Probit / combustion branch)', releaseStatus: 'research', references: ['epa-aegl-tsds', 'tno-probit'] },
  { id: 'special-gas-interlock-tradeoff', version: '2.0.0', task: 'interlock-tradeoff (voting spurious trip vs PFD)', releaseStatus: 'research', references: ['iec-61511'] },
  { id: 'special-gas-sensitivity', version: '2.0.0', task: 'uncertainty (Monte Carlo / LHS + Sobol)', releaseStatus: 'research', references: [] },
  { id: 'special-gas-compliance', version: '2.0.0', task: 'compliance (SG-R01..SG-R10)', releaseStatus: 'research', references: ['gb-50646-2020', 'gb-t-50493-2019'] },
  { id: 'special-gas-barriers', version: '2.0.0', task: 'barrier-analysis (FMEA / HAZOP / LOPA)', releaseStatus: 'research', references: ['iec-61511', 'isa-84'] }
])
