import { SPECIAL_GAS_BARRIERS } from '../../../shared/domain/specialGas/barrierCatalog.js'
import { SPECIAL_GAS_EQUIPMENT } from '../../../shared/domain/specialGas/equipmentCatalog.js'
import { SPECIAL_GAS_MATERIALS } from '../../../shared/domain/specialGas/materialCatalog.js'
import { SPECIAL_GAS_SOURCES } from '../../../shared/domain/specialGas/sourceCatalog.js'

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  return Object.freeze(value)
}

function cloneFrozen(value) {
  return deepFreeze(structuredClone(value))
}

export function createSpecialGasCatalogRegistry({ sources = SPECIAL_GAS_SOURCES, materials = SPECIAL_GAS_MATERIALS, equipment = SPECIAL_GAS_EQUIPMENT, barriers = SPECIAL_GAS_BARRIERS } = {}) {
  const sourceMap = new Map(sources.map((item) => [String(item.id), cloneFrozen(item)]))
  const materialMap = new Map(materials.map((item) => [String(item.id), cloneFrozen(item)]))
  const equipmentMap = new Map(equipment.map((item) => [String(item.id), cloneFrozen(item)]))
  const barrierMap = new Map(barriers.map((item) => [String(item.id), cloneFrozen(item)]))

  function requireSources(ids = []) {
    return ids.map((id) => {
      const source = sourceMap.get(String(id))
      if (!source) throw new Error(`未登记来源: ${id}`)
      return source
    })
  }

  function readiness(ids = []) {
    if (!ids.length) return 'data-insufficient'
    const records = requireSources(ids)
    return records.every((source) => source.verificationStatus === 'verified') ? 'verified' : 'candidate'
  }

  return Object.freeze({
    listSources: () => [...sourceMap.values()].map(cloneFrozen),
    listMaterials: () => [...materialMap.values()].map(cloneFrozen),
    requireMaterial: (id) => cloneFrozen(materialMap.get(String(id)) || (() => { throw new Error(`未登记物质: ${id}`) })()),
    listEquipment: () => [...equipmentMap.values()].map(cloneFrozen),
    requireEquipment: (id) => cloneFrozen(equipmentMap.get(String(id)) || (() => { throw new Error(`未登记设备模板: ${id}`) })()),
    listBarriers: () => [...barrierMap.values()].map(cloneFrozen),
    requireSources,
    resolveEvidenceReadiness: readiness
  })
}
