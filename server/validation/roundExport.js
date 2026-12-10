import { buildBlindPacketBundle } from './blindPacket.js'
import { canonicalStringify, sha256Text } from './canonical.js'

export function createBlindRoundExport(preparedCases, options = {}) {
  if (!Array.isArray(preparedCases) || preparedCases.length === 0) throw new Error('Blind round export requires prepared cases')
  const projectId = String(options.projectId || '')
  const round = String(options.round || '')
  if (!projectId) throw new Error('Blind round export projectId is required')
  if (!['a', 'b'].includes(round)) throw new Error('Blind round export must use round a or b')
  const orderedCases = [...preparedCases].sort((left, right) => (
    Number(left.selectionOrder || 0) - Number(right.selectionOrder || 0)
    || String(left.caseId).localeCompare(String(right.caseId))
  ))
  const packetLines = []
  const privateMapLines = []
  for (const item of orderedCases) {
    const candidates = item?.candidatePool?.artifact?.candidates
    if (!Array.isArray(candidates) || candidates.length === 0) {
      throw new Error(`Case ${item?.caseId || ''} does not have a prepared candidate pool`)
    }
    const bundle = buildBlindPacketBundle({
      projectId,
      caseId: String(item.caseId),
      accident: item.accident
    }, candidates, { round })
    packetLines.push(canonicalStringify(bundle.packet))
    privateMapLines.push(canonicalStringify({
      projectId,
      caseId: String(item.caseId),
      round,
      candidateMap: bundle.candidateMap
    }))
  }
  const inputJsonl = `${packetLines.join('\n')}\n`
  const privateMapJsonl = `${privateMapLines.join('\n')}\n`
  const manifestBase = {
    schemaVersion: 'validation-blind-round-export-v1',
    projectId,
    round,
    caseCount: orderedCases.length,
    inputHash: sha256Text(inputJsonl),
    privateMapHash: sha256Text(privateMapJsonl)
  }
  return {
    manifest: { ...manifestBase, manifestHash: sha256Text(canonicalStringify(manifestBase)) },
    inputJsonl,
    privateMapJsonl
  }
}
