import { buildCandidatePool } from './candidatePool.js'
import { canonicalStringify, sha256Text } from './canonical.js'

function addCounts(target, source = {}) {
  for (const [key, value] of Object.entries(source)) target[key] = (target[key] || 0) + Number(value || 0)
}

export async function createCandidateArtifactSet(projectCases, accidents, rankers, options = {}) {
  if (!Array.isArray(projectCases)) throw new TypeError('Validation project cases must be an array')
  if (!Array.isArray(accidents)) throw new TypeError('Validation accidents must be an array')
  const expectedCaseCount = Number(options.expectedCaseCount ?? 120)
  if (!Number.isInteger(expectedCaseCount) || expectedCaseCount <= 0) throw new Error('Expected case count must be a positive integer')
  if (projectCases.length !== expectedCaseCount) {
    throw new Error(`Candidate preparation requires ${expectedCaseCount} project cases, received ${projectCases.length}`)
  }
  const projectId = String(options.projectId || '')
  if (!projectId) throw new Error('Candidate preparation projectId is required')
  const orderedCases = [...projectCases].sort((left, right) => (
    Number(left.selectionOrder || 0) - Number(right.selectionOrder || 0)
    || String(left.caseId).localeCompare(String(right.caseId))
  ))
  const preparedCases = []
  const aggregateRankerCounts = {}
  const aggregateControlCounts = {}
  const aggregateControlDeficits = {}
  const aggregateControlTierCounts = {}
  for (const item of orderedCases) {
    const caseId = String(item?.caseId || '')
    if (!caseId || !item?.accident) throw new Error('Candidate preparation case is incomplete')
    const pool = await buildCandidatePool(item.accident, accidents, rankers, options)
    addCounts(aggregateRankerCounts, pool.manifest.rankerCounts)
    addCounts(aggregateControlCounts, pool.manifest.controlCounts)
    addCounts(aggregateControlDeficits, pool.manifest.controlDeficits)
    addCounts(aggregateControlTierCounts, pool.manifest.controlTierCounts)
    preparedCases.push({
      caseId,
      selectionOrder: Number(item.selectionOrder || preparedCases.length + 1),
      difficulty: String(item.difficulty || ''),
      partition: String(item.partition || ''),
      accident: item.accident,
      candidatePool: { manifest: pool.manifest, artifact: pool.artifact }
    })
  }
  const poolSizes = preparedCases.map((item) => item.candidatePool.artifact.candidates.length)
  const manifestBase = {
    schemaVersion: 'validation-candidate-artifacts-v1',
    projectId,
    seed: Number(options.seed ?? 20260713),
    caseCount: preparedCases.length,
    algorithmVersion: String(options.algorithmVersion || ''),
    featureSchemaVersion: String(options.featureSchemaVersion || ''),
    datasetSignature: String(options.datasetSignature || ''),
    rankerVersions: {
      bm25: String(options.rankerVersions?.bm25 || ''),
      sbert: String(options.rankerVersions?.sbert || ''),
      structured: String(options.rankerVersions?.structured || '')
    },
    poolSizes: {
      minimum: Math.min(...poolSizes),
      maximum: Math.max(...poolSizes),
      mean: poolSizes.reduce((sum, value) => sum + value, 0) / poolSizes.length
    },
    rankerCounts: aggregateRankerCounts,
    controlCounts: aggregateControlCounts,
    controlDeficits: aggregateControlDeficits,
    controlTierCounts: aggregateControlTierCounts
  }
  const artifactHash = sha256Text(canonicalStringify({ manifest: manifestBase, cases: preparedCases }))
  return { manifest: { ...manifestBase, artifactHash }, cases: preparedCases }
}
