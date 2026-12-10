import { createHash } from 'node:crypto'

function notReady(message) { const error = new Error(message); error.code = 'SPECIAL_GAS_VALIDATION_NOT_READY'; return error }

function hash(value) { return createHash('sha256').update(JSON.stringify(value)).digest('hex') }

export function freezeSpecialGasProject(input = {}, { now = () => new Date().toISOString() } = {}) {
  const rounds = input.rounds || []
  if (rounds.length !== 2 || !rounds.some((round) => round.roundKey === 'round-a') || !rounds.some((round) => round.roundKey === 'round-b')) throw notReady('必须完成 round-a 和 round-b 两轮盲标')
  if (rounds.some((round) => Number(round.caseCount) !== 24)) throw notReady('每轮必须包含完整24例')
  const roundA = rounds.find((round) => round.roundKey === 'round-a')
  const roundB = rounds.find((round) => round.roundKey === 'round-b')
  if (rounds.some((round) => round.status && !['complete', 'frozen', 'imported'].includes(String(round.status)))) throw notReady('两轮盲标尚未完成导入')
  if (roundA.fileHash === roundB.fileHash) throw notReady('两轮盲标文件哈希必须不同')
  if (rounds.some((round) => round.handbookHash !== input.handbookHash)) throw notReady('盲标手册哈希不一致')
  const cases = input.cases || []
  if (cases.length !== 24 || cases.some((item) => !String(item?.caseId || '').trim() || !item.reference || typeof item.reference !== 'object')) throw notReady('冻结案例必须包含完整24例参考数据')
  const reviews = input.userReviews || input.reviews || []
  const caseIds = new Set(cases.map((item) => item.caseId))
  const reviewIds = new Set(reviews.map((review) => review.caseId))
  if (caseIds.size !== 24 || reviewIds.size !== 24 || [...caseIds].some((caseId) => !reviewIds.has(caseId)) || [...reviewIds].some((caseId) => !caseIds.has(caseId)) || reviews.some((review) => review.status !== 'human-reviewed')) throw notReady('用户复核未完成')
  if ((input.disputes || []).some((dispute) => dispute.status !== 'resolved')) throw notReady('存在未解决争议')
  const snapshot = {
    projectId: input.projectId,
    handbookHash: input.handbookHash,
    manifestHash: input.manifestHash,
    rounds: [roundA, roundB].map(({ roundKey, status, caseCount, fileHash, handbookHash }) => ({ roundKey, status, caseCount, fileHash, handbookHash })),
    caseCount: cases.length,
    cases: cases.map(({ caseId, materialId, scenario, reference }) => ({ caseId, materialId, scenario, referenceHash: hash(reference) })),
    reviewCount: reviews.length
  }
  const frozenSnapshotHash = hash(snapshot)
  return { ...snapshot, status: 'frozen', frozenSnapshotHash, frozenAt: now(), validationStatus: 'research' }
}
