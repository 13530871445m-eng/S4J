import { ACCIMAP_LEVELS, SECONDARY_CAUSES } from '../config/accimapLevels.js'

const CAUSE_LEVEL_BY_NUM = new Map(SECONDARY_CAUSES.map((cause) => [cause.num, cause.levelId]))
const VALID_LEVEL_IDS = new Set(ACCIMAP_LEVELS.map((level) => level.id))

function toLevelId(value) {
  const levelId = Number(value)
  return VALID_LEVEL_IDS.has(levelId) ? levelId : null
}

function levelIdFromCauseNum(value) {
  return CAUSE_LEVEL_BY_NUM.get(Number(value)) ?? null
}

/**
 * Unique AcciMap layer IDs evidenced by an accident record.
 * Cause-code counts are not layers: several codes can sit on the same layer.
 */
export function accimapLayerIds(accident = {}) {
  const ids = new Set()
  const records = Array.isArray(accident?.accimapCauseRecords) ? accident.accimapCauseRecords : []

  if (records.length > 0) {
    for (const record of records) {
      const fromRecord = toLevelId(record?.levelId)
      const fromCause = levelIdFromCauseNum(record?.num ?? record?.causeNum)
      const levelId = fromRecord ?? fromCause
      if (levelId != null) ids.add(levelId)
    }
    return ids
  }

  const causes = Array.isArray(accident?.accimapCauses) ? accident.accimapCauses : []
  for (const cause of causes) {
    const levelId = levelIdFromCauseNum(cause)
    if (levelId != null) ids.add(levelId)
  }
  return ids
}

export function countAccimapLayers(accident = {}) {
  return accimapLayerIds(accident).size
}

export function hasCompleteAccimapCoverage(accident = {}, minimumLayers = 4) {
  return countAccimapLayers(accident) >= minimumLayers
}

export const ACCIMAP_CONFIGURED_LAYER_COUNT = ACCIMAP_LEVELS.length
