export const SPECIAL_GAS_MATERIALS = Object.freeze([
  { id: 'silane-v1', name: '硅烷', status: 'candidate', references: ['nist-silane', 'nfpa-silane', 'equipment-manufacturer'], properties: { molarMassKgMol: 0.03212, gamma: 1.31, flammability: { lowerVolumeFraction: 0.014, upperVolumeFraction: 0.99 } } },
  { id: 'hydrogen-v1', name: '氢气', status: 'candidate', references: ['nist-h2', 'osha-hydrogen', 'equipment-manufacturer'], properties: { molarMassKgMol: 0.002016, gamma: 1.4, flammability: { lowerVolumeFraction: 0.04, upperVolumeFraction: 0.75 } } },
  { id: 'chlorine-v1', name: '氯气', status: 'candidate', references: ['nist-chlorine', 'aiha-chlorine', 'equipment-manufacturer'], properties: { molarMassKgMol: 0.0709, gamma: 1.34, exposure: { referencePpm: 0.5 } } }
])
