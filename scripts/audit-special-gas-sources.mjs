import { SPECIAL_GAS_EQUIPMENT } from '../shared/domain/specialGas/equipmentCatalog.js'
import { SPECIAL_GAS_MATERIALS } from '../shared/domain/specialGas/materialCatalog.js'
import { SPECIAL_GAS_SOURCES } from '../shared/domain/specialGas/sourceCatalog.js'
import { SPECIAL_GAS_BARRIERS } from '../shared/domain/specialGas/barrierCatalog.js'

const sourceIds = new Set(SPECIAL_GAS_SOURCES.map((source) => source.id))
const references = [
  ...SPECIAL_GAS_MATERIALS.flatMap((item) => item.references || []),
  ...SPECIAL_GAS_EQUIPMENT.flatMap((item) => item.references || []),
  ...SPECIAL_GAS_BARRIERS.flatMap((item) => item.references || [])
]
const danglingReferences = [...new Set(references.filter((id) => !sourceIds.has(id)))]
const invalidUrls = SPECIAL_GAS_SOURCES.filter((source) => {
  try { return !['http:', 'https:'].includes(new URL(source.url).protocol) } catch { return true }
}).map((source) => source.id)
const verifiedWithoutVerifier = SPECIAL_GAS_SOURCES.filter((source) => source.verificationStatus === 'verified' && (!source.verifiedAt || !source.verifiedBy)).map((source) => source.id)
const output = {
  ok: danglingReferences.length === 0 && invalidUrls.length === 0 && verifiedWithoutVerifier.length === 0,
  danglingReferences,
  invalidUrls,
  verifiedWithoutVerifier,
  candidateCount: SPECIAL_GAS_SOURCES.filter((source) => source.verificationStatus === 'candidate').length
}
console.log(JSON.stringify(output, null, 2))
if (!output.ok) process.exitCode = 1

