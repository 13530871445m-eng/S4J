import { pickRawFields } from './blindPacket.js'
import { buildDuplicateGroup, validationStableHash } from './sampler.js'

const RANKER_NAMES = Object.freeze(['bm25', 'sbert', 'structured'])
const CONTROL_KINDS = Object.freeze({
  SAME_TYPE_DIFFERENT_CONTEXT: 'same-type-different-context',
  SAME_CONTEXT_DIFFERENT_TYPE: 'same-context-different-type',
  DETERMINISTIC_NEGATIVE: 'deterministic-negative'
})

function accidentId(accident) {
  const value = accident?.id ?? accident?.external_id ?? accident?.事故ID
  if (value == null || String(value).trim() === '') throw new Error('Candidate accident id is required')
  return String(value)
}

function resultId(item) {
  if (item == null) return ''
  if (typeof item !== 'object') return String(item)
  const value = item.id ?? item.accidentId ?? item.candidateId ?? item.accident?.id
  return value == null ? '' : String(value)
}

function normalized(value) {
  return String(value ?? '').normalize('NFKC').replace(/\s+/g, '').trim().toLowerCase()
}

function rankerScore(item) {
  if (!item || typeof item !== 'object') return null
  const value = item.score ?? item.similarityScore ?? item.structuredScore ?? item.bm25Raw
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function selectStable(items, count, seed, queryId, kind) {
  return [...items]
    .sort((left, right) => validationStableHash(`${seed}:${queryId}:${kind}:${accidentId(left)}`)
      .localeCompare(validationStableHash(`${seed}:${queryId}:${kind}:${accidentId(right)}`)))
    .slice(0, count)
}

function selectTieredControls(tiers, count, seed, queryId, kind) {
  const selected = []
  const selectedIds = new Set()
  for (const { tier, items } of tiers) {
    if (selected.length >= count) break
    const available = items.filter((item) => !selectedIds.has(accidentId(item)))
    const tierSelection = selectStable(available, count - selected.length, seed, queryId, `${kind}:${tier}`)
    for (const item of tierSelection) {
      selectedIds.add(accidentId(item))
      selected.push({ item, tier })
    }
  }
  return selected
}

function sourceOrder(name) {
  const index = RANKER_NAMES.indexOf(name)
  return index < 0 ? RANKER_NAMES.length : index
}

export async function buildCandidatePool(query, accidents, rankers, options = {}) {
  if (!query || typeof query !== 'object') throw new TypeError('A query accident is required')
  if (!Array.isArray(accidents)) throw new TypeError('Accidents must be an array')
  if (!rankers || typeof rankers !== 'object') throw new TypeError('Candidate rankers are required')
  for (const name of RANKER_NAMES) {
    if (typeof rankers[name] !== 'function') throw new Error(`${name.toUpperCase()} ranker is required`)
  }

  const seed = Number(options.seed ?? 20260713)
  if (!Number.isInteger(seed)) throw new Error('Candidate-pool seed must be an integer')
  const queryId = accidentId(query)
  const queryDuplicateGroup = buildDuplicateGroup(query)
  const corpus = accidents
    .filter((item) => accidentId(item) !== queryId && buildDuplicateGroup(item) !== queryDuplicateGroup)
    .sort((left, right) => accidentId(left).localeCompare(accidentId(right)))
  const accidentsById = new Map(corpus.map((item) => [accidentId(item), item]))
  const candidateMap = new Map()

  const ensureCandidate = (id) => {
    const accident = accidentsById.get(id)
    if (!accident) return null
    if (!candidateMap.has(id)) {
      candidateMap.set(id, { candidateId: id, accident, sources: [], controlKinds: [], controlMatches: [] })
    }
    return candidateMap.get(id)
  }

  const rankerCounts = {}
  for (const name of RANKER_NAMES) {
    let output
    try {
      output = await rankers[name](query, corpus, 20)
    } catch (error) {
      const label = name === 'sbert' ? 'SBERT' : name.toUpperCase()
      throw new Error(`${label} ranker unavailable: ${error?.message || error}`)
    }
    if (!Array.isArray(output)) throw new Error(`${name.toUpperCase()} ranker must return an array`)
    let accepted = 0
    output.slice(0, 20).forEach((item, index) => {
      const id = resultId(item)
      const candidate = ensureCandidate(id)
      if (!candidate) return
      if (!candidate.sources.some((source) => source.name === name)) {
        candidate.sources.push({
          name,
          rank: Number.isInteger(item?.rank) && item.rank > 0 ? item.rank : index + 1,
          score: rankerScore(item)
        })
        accepted += 1
      }
    })
    rankerCounts[name] = accepted
  }

  const queryType = normalized(query.事故类型)
  const queryEquipment = normalized(query.工艺设备)
  const queryUnitOperation = normalized(query.单元操作)
  const queryChemicalProcess = normalized(query.化工工艺)
  const differentType = (item) => {
    const type = normalized(item.事故类型)
    return Boolean(queryType && type && type !== queryType)
  }
  const sameType = (item) => Boolean(queryType && normalized(item.事故类型) === queryType)
  const sameContextTiers = [
    {
      tier: 'exact-equipment',
      items: corpus.filter((item) => queryEquipment && differentType(item) && normalized(item.工艺设备) === queryEquipment)
    },
    {
      tier: 'same-unit-operation',
      items: corpus.filter((item) => queryUnitOperation && differentType(item) && normalized(item.单元操作) === queryUnitOperation)
    },
    {
      tier: 'same-chemical-process',
      items: corpus.filter((item) => queryChemicalProcess && differentType(item) && normalized(item.化工工艺) === queryChemicalProcess)
    }
  ]
  const differentContextTiers = [
    {
      tier: 'different-equipment',
      items: corpus.filter((item) => {
        const equipment = normalized(item.工艺设备)
        return Boolean(queryEquipment && sameType(item) && equipment && equipment !== queryEquipment)
      })
    },
    {
      tier: 'different-unit-operation',
      items: corpus.filter((item) => {
        const unitOperation = normalized(item.单元操作)
        return Boolean(queryUnitOperation && sameType(item) && unitOperation && unitOperation !== queryUnitOperation)
      })
    },
    {
      tier: 'different-chemical-process',
      items: corpus.filter((item) => {
        const chemicalProcess = normalized(item.化工工艺)
        return Boolean(queryChemicalProcess && sameType(item) && chemicalProcess && chemicalProcess !== queryChemicalProcess)
      })
    }
  ]

  const addControl = (item, kind, tier) => {
    const candidate = ensureCandidate(accidentId(item))
    if (candidate && !candidate.controlKinds.includes(kind)) candidate.controlKinds.push(kind)
    if (candidate && !candidate.controlMatches.some((match) => match.kind === kind)) {
      candidate.controlMatches.push({ kind, tier })
    }
  }
  const sameTypeControls = selectTieredControls(
    differentContextTiers,
    5,
    seed,
    queryId,
    CONTROL_KINDS.SAME_TYPE_DIFFERENT_CONTEXT
  )
  const sameContextControls = selectTieredControls(
    sameContextTiers,
    5,
    seed,
    queryId,
    CONTROL_KINDS.SAME_CONTEXT_DIFFERENT_TYPE
  )
  for (const { item, tier } of sameTypeControls) {
    addControl(item, CONTROL_KINDS.SAME_TYPE_DIFFERENT_CONTEXT, tier)
  }
  for (const { item, tier } of sameContextControls) {
    addControl(item, CONTROL_KINDS.SAME_CONTEXT_DIFFERENT_TYPE, tier)
  }

  const reservedControlIds = new Set([
    ...sameContextTiers.flatMap((entry) => entry.items.map(accidentId)),
    ...differentContextTiers.flatMap((entry) => entry.items.map(accidentId))
  ])
  const negativeCandidates = corpus.filter((item) => {
    const id = accidentId(item)
    if (candidateMap.has(id) || reservedControlIds.has(id)) return false
    const type = normalized(item.事故类型)
    const equipment = normalized(item.工艺设备)
    return type !== queryType && equipment !== queryEquipment
  })
  const negativeControls = selectStable(negativeCandidates, 5, seed, queryId, CONTROL_KINDS.DETERMINISTIC_NEGATIVE)
  if (negativeControls.length < 5) {
    throw new Error(`${CONTROL_KINDS.DETERMINISTIC_NEGATIVE} controls require 5 candidates, but only ${negativeControls.length} are available`)
  }
  for (const item of negativeControls) {
    addControl(item, CONTROL_KINDS.DETERMINISTIC_NEGATIVE, 'sha256-seeded')
  }

  const candidates = [...candidateMap.values()]
    .map((item) => ({
      ...item,
      sources: [...item.sources].sort((left, right) => sourceOrder(left.name) - sourceOrder(right.name) || left.rank - right.rank),
      controlKinds: [...item.controlKinds].sort(),
      controlMatches: [...item.controlMatches].sort((left, right) => left.kind.localeCompare(right.kind) || left.tier.localeCompare(right.tier))
    }))
    .sort((left, right) => {
      const leftSource = left.sources[0]
      const rightSource = right.sources[0]
      const leftPriority = leftSource ? sourceOrder(leftSource.name) * 100 + leftSource.rank : 10000
      const rightPriority = rightSource ? sourceOrder(rightSource.name) * 100 + rightSource.rank : 10000
      return leftPriority - rightPriority
        || validationStableHash(`${seed}:${queryId}:candidate:${left.candidateId}`)
          .localeCompare(validationStableHash(`${seed}:${queryId}:candidate:${right.candidateId}`))
    })

  const manifest = {
    seed,
    queryId,
    algorithmVersion: String(options.algorithmVersion || ''),
    datasetSignature: String(options.datasetSignature || ''),
    rankerVersions: Object.fromEntries(RANKER_NAMES.map((name) => [name, String(options.rankerVersions?.[name] || '')])),
    rankerCounts,
    candidateCount: candidates.length,
    controlCounts: Object.fromEntries(Object.values(CONTROL_KINDS).map((kind) => [
      kind,
      candidates.filter((item) => item.controlKinds.includes(kind)).length
    ])),
    controlDeficits: Object.fromEntries(Object.values(CONTROL_KINDS).map((kind) => [
      kind,
      Math.max(0, 5 - candidates.filter((item) => item.controlKinds.includes(kind)).length)
    ])),
    controlTierCounts: candidates
      .flatMap((item) => item.controlMatches)
      .reduce((counts, match) => {
        const key = `${match.kind}:${match.tier}`
        counts[key] = (counts[key] || 0) + 1
        return counts
      }, {})
  }

  return {
    manifest,
    artifact: { queryId, candidates },
    blindView: candidates.map((item) => ({ id: item.candidateId, accident: pickRawFields(item.accident) }))
  }
}

export { CONTROL_KINDS, RANKER_NAMES }
