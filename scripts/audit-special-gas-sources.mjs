import { SPECIAL_GAS_EQUIPMENT } from '../shared/domain/specialGas/equipmentCatalog.js'
import { SPECIAL_GAS_MATERIALS } from '../shared/domain/specialGas/materialCatalog.js'
import { SPECIAL_GAS_SOURCES } from '../shared/domain/specialGas/sourceCatalog.js'
import { SPECIAL_GAS_BARRIERS } from '../shared/domain/specialGas/barrierCatalog.js'
import { CLASSIC_SPECIAL_GAS_ACCIDENTS } from '../shared/domain/specialGas/classicAccidents.js'

const PRIORITY_SOURCE_IDS = [
  'nist-silane', 'nist-h2', 'nist-chlorine', 'nist-phosphine', 'nist-arsine', 'nist-ammonia', 'niosh-npg', 'epa-aegl-tsds',
  'osha-hydrogen', 'gb-50646-2020', 'gb-t-50493-2019', 'gbz-2-1-2019'
]
const COMMERCIAL_SOURCE_IDS = ['semi-s2', 'cga-g13', 'nfpa-318', 'nfpa-silane', 'iec-61511', 'isa-84', 'aiha-chlorine']
const GENERIC_HOME_URLS = [
  'https://std.samr.gov.cn/',
  'https://std.samr.gov.cn',
  'https://www.nhc.gov.cn/',
  'https://www.cdc.gov/niosh/npg/default.html',
  'https://www.epa.gov/aegl/access-acute-exposure-guideline-levels-aegls-values'
]

const sourceIds = new Set(SPECIAL_GAS_SOURCES.map((source) => source.id))
const references = [
  ...SPECIAL_GAS_MATERIALS.flatMap((item) => item.references || []),
  ...SPECIAL_GAS_EQUIPMENT.flatMap((item) => item.references || []),
  ...SPECIAL_GAS_BARRIERS.flatMap((item) => item.references || []),
  ...SPECIAL_GAS_MATERIALS.flatMap((item) => (item.properties?.thresholdReferences || []).map((ref) => ref.sourceRef)),
  ...SPECIAL_GAS_EQUIPMENT.flatMap((item) => (item.hazopRules || []).map((rule) => rule.sourceRef)),
  ...CLASSIC_SPECIAL_GAS_ACCIDENTS.flatMap((item) => item.sourceRefs || [])
]
const danglingReferences = [...new Set(references.filter((id) => id && !sourceIds.has(id)))]
const invalidUrls = SPECIAL_GAS_SOURCES.filter((source) => {
  try { return !['http:', 'https:'].includes(new URL(source.url).protocol) } catch { return true }
}).map((source) => source.id)
const verifiedWithoutVerifier = SPECIAL_GAS_SOURCES.filter((source) => source.verificationStatus === 'verified' && (!source.verifiedAt || !source.verifiedBy)).map((source) => source.id)
const verifiedGenericHomepage = SPECIAL_GAS_SOURCES.filter((source) => source.verificationStatus === 'verified' && GENERIC_HOME_URLS.includes(String(source.url || '').replace(/\/$/, '') + (String(source.url || '').endsWith('/') ? '/' : ''))).map((source) => source.id)
const verifiedWithoutLocator = SPECIAL_GAS_SOURCES.filter((source) => {
  if (source.verificationStatus !== 'verified') return false
  const locator = String(source.locator || '')
  return !locator || /待人工|首页|homepage|web$/i.test(locator)
}).map((source) => source.id)
const commercialVerified = SPECIAL_GAS_SOURCES.filter((source) => COMMERCIAL_SOURCE_IDS.includes(source.id) && source.verificationStatus === 'verified' && (!source.verifiedAt || !source.verifiedBy)).map((source) => source.id)
const unsignedCommercial = SPECIAL_GAS_SOURCES.filter((source) => COMMERCIAL_SOURCE_IDS.includes(source.id) && source.verificationStatus !== 'candidate' && source.verificationStatus !== 'verified').map((source) => source.id)
const classicUnsignedVerified = CLASSIC_SPECIAL_GAS_ACCIDENTS.filter((item) => item.verificationStatus === 'verified').map((item) => item.id)
const missingPriority = PRIORITY_SOURCE_IDS.filter((id) => !sourceIds.has(id))

const output = {
  ok: danglingReferences.length === 0
    && invalidUrls.length === 0
    && verifiedWithoutVerifier.length === 0
    && verifiedGenericHomepage.length === 0
    && verifiedWithoutLocator.length === 0
    && commercialVerified.length === 0
    && unsignedCommercial.length === 0
    && classicUnsignedVerified.length === 0
    && missingPriority.length === 0,
  danglingReferences,
  invalidUrls,
  verifiedWithoutVerifier,
  verifiedGenericHomepage,
  verifiedWithoutLocator,
  commercialVerified,
  unsignedCommercial,
  classicUnsignedVerified,
  missingPriority,
  candidateCount: SPECIAL_GAS_SOURCES.filter((source) => source.verificationStatus === 'candidate').length
}
console.log(JSON.stringify(output, null, 2))
if (!output.ok) process.exitCode = 1
