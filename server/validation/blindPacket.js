import { createHash } from 'node:crypto'

const RAW_FIELD_KEYS = Object.freeze([
  '时间', '年', '月', '日', '事故名称', '涉事单位', '省份', '事故类型',
  '化工工艺', '是否为危险化学品', '事故等级', '死亡人数', '受伤人数',
  '经济损失', '单元操作', '工艺设备', '工艺操作', '运营阶段', '行业',
  '直接原因', '间接原因', '网址'
])

function hash(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

function pickRawFields(accident = {}) {
  const result = {}
  for (const key of RAW_FIELD_KEYS) {
    if (accident[key] != null) result[key] = accident[key]
  }
  return result
}

function realCandidateId(candidate) {
  const value = candidate?.id ?? candidate?.candidateId ?? candidate?.accidentId ?? candidate?.accident?.id
  if (value == null || String(value).trim() === '') throw new Error('Candidate id is required')
  return String(value)
}

function orderCandidates(candidates, round, queryId) {
  const orderForRound = (targetRound) => candidates
    .map((candidate) => ({ candidate, realId: realCandidateId(candidate) }))
    .sort((left, right) => hash(`${targetRound}:${queryId}:${left.realId}`).localeCompare(hash(`${targetRound}:${queryId}:${right.realId}`)))

  const ordered = orderForRound(round)
  if (round !== 'b' || ordered.length < 2) return ordered

  const roundAIds = orderForRound('a').map((item) => item.realId)
  const roundBIds = ordered.map((item) => item.realId)
  if (roundAIds.some((id, index) => id !== roundBIds[index])) return ordered

  const offset = 1 + (Number.parseInt(hash(`b:${queryId}:different-order`).slice(0, 8), 16) % (ordered.length - 1))
  return ordered.slice(offset).concat(ordered.slice(0, offset))
}

export function buildBlindPacketBundle(caseRecord, candidates, { round } = {}) {
  if (!['a', 'b'].includes(round)) throw new Error('Blind packet round must be a or b')
  if (!caseRecord?.projectId || !caseRecord?.caseId || !caseRecord?.accident) throw new Error('Blind packet case record is incomplete')
  if (!Array.isArray(candidates)) throw new TypeError('Blind packet candidates must be an array')
  const queryId = String(caseRecord.caseId)
  const ordered = orderCandidates(candidates, round, queryId)

  const candidateMap = {}
  const packet = {
    schemaVersion: 'retrieval-trace-blind-v1',
    projectId: String(caseRecord.projectId),
    caseId: queryId,
    round,
    query: { caseId: queryId, fields: pickRawFields(caseRecord.accident) },
    candidates: ordered.map(({ candidate, realId }, index) => {
      const candidateId = `C${String(index + 1).padStart(3, '0')}`
      candidateMap[candidateId] = realId
      return { candidateId, fields: pickRawFields(candidate.accident || candidate) }
    })
  }
  return { packet, candidateMap }
}

export function buildBlindPacket(caseRecord, candidates, options = {}) {
  return buildBlindPacketBundle(caseRecord, candidates, options).packet
}

export { RAW_FIELD_KEYS, pickRawFields }
