import { describe, expect, it, vi } from 'vitest'

import { buildCandidatePool } from '../validation/candidatePool.js'

function accident(id, accidentType, equipment, overrides = {}) {
  return {
    id,
    事故名称: `${id}事故`,
    时间: `2026-01-${String((Number(String(id).replace(/\D/g, '')) || 1) % 28 + 1).padStart(2, '0')}`,
    涉事单位: `${id}单位`,
    事故类型: accidentType,
    工艺设备: equipment,
    直接原因: `${id}直接原因`,
    间接原因: `${id}间接原因`,
    ...overrides
  }
}

function ranked(ids, scoreBase = 1) {
  return ids.map((id, index) => ({ id, score: Number((scoreBase - index * 0.01).toFixed(4)) }))
}

function fixture() {
  const query = accident('q-1', '火灾', '反应釜', {
    事故名称: '反应釜动火火灾',
    时间: '2026-01-01',
    涉事单位: '甲单位'
  })
  const duplicate = accident('dup-1', '火灾', '反应釜', {
    事故名称: query.事故名称,
    时间: query.时间,
    涉事单位: query.涉事单位
  })
  const sameTypeDifferentEquipment = Array.from({ length: 7 }, (_, index) =>
    accident(`st-${index + 1}`, '火灾', `储罐-${index + 1}`))
  const sameEquipmentDifferentType = Array.from({ length: 7 }, (_, index) =>
    accident(`se-${index + 1}`, index % 2 ? '泄漏' : '爆炸', '反应釜'))
  const regular = Array.from({ length: 12 }, (_, index) =>
    accident(`r-${index + 1}`, index % 2 ? '中毒' : '坍塌', `设备-${index + 1}`))
  const negatives = Array.from({ length: 12 }, (_, index) =>
    accident(`n-${index + 1}`, '其他', `管道-${index + 1}`))
  return {
    query,
    duplicate,
    accidents: [query, duplicate, ...sameTypeDifferentEquipment, ...sameEquipmentDifferentType, ...regular, ...negatives]
  }
}

describe('validation candidate pool', () => {
  it('unions three top-20 rankers, excludes self/duplicates, and adds exact control groups', async () => {
    const { query, duplicate, accidents } = fixture()
    const rankerCalls = []
    const makeRanker = (name, ids) => vi.fn(async (receivedQuery, corpus, limit) => {
      rankerCalls.push({ name, receivedQuery, corpus, limit })
      return ranked(ids)
    })
    const rankers = {
      bm25: makeRanker('bm25', [query.id, duplicate.id, 'r-1', 'r-2', 'st-1']),
      sbert: makeRanker('sbert', ['r-2', 'r-3', 'se-1']),
      structured: makeRanker('structured', ['r-3', 'r-4', 'n-1'])
    }

    const result = await buildCandidatePool(query, accidents, rankers, {
      seed: 20260713,
      algorithmVersion: 'candidate-pool-v1',
      datasetSignature: 'dataset-sha256',
      rankerVersions: { bm25: 'bm25-v2', sbert: 'sbert-miniLM-v1', structured: 'structured-v1' }
    })

    expect(rankerCalls).toHaveLength(3)
    expect(rankerCalls.every((call) => call.limit === 20)).toBe(true)
    expect(rankerCalls.every((call) => call.receivedQuery === query)).toBe(true)
    expect(rankerCalls.every((call) => call.corpus.every((item) => ![query.id, duplicate.id].includes(item.id)))).toBe(true)

    const ids = result.artifact.candidates.map((item) => item.candidateId)
    expect(ids).not.toContain(query.id)
    expect(ids).not.toContain(duplicate.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(result.artifact.candidates.find((item) => item.candidateId === 'r-2')?.sources).toHaveLength(2)
    expect(result.artifact.candidates.find((item) => item.candidateId === 'r-3')?.sources).toHaveLength(2)
    expect(result.artifact.candidates.filter((item) => item.controlKinds.includes('same-type-different-context'))).toHaveLength(5)
    expect(result.artifact.candidates.filter((item) => item.controlKinds.includes('same-context-different-type'))).toHaveLength(5)
    expect(result.artifact.candidates.filter((item) => item.controlKinds.includes('deterministic-negative'))).toHaveLength(5)
    expect(result.manifest).toMatchObject({
      seed: 20260713,
      algorithmVersion: 'candidate-pool-v1',
      datasetSignature: 'dataset-sha256',
      rankerVersions: { bm25: 'bm25-v2', sbert: 'sbert-miniLM-v1', structured: 'structured-v1' }
    })

    expect(result.blindView.map((item) => item.id)).toEqual(ids)
    expect(JSON.stringify(result.blindView)).not.toMatch(/similarity|score|rank|source|model|algorithm|control/i)
    expect(result.blindView.every((item) => item.accident?.事故名称)).toBe(true)
  })

  it('selects deterministic controls and negatives independent of accident input order', async () => {
    const { query, accidents } = fixture()
    const rankers = {
      bm25: async () => ranked(['r-1', 'r-2']),
      sbert: async () => ranked(['r-3', 'r-4']),
      structured: async () => ranked(['r-5', 'r-6'])
    }
    const options = { seed: 20260713, algorithmVersion: 'candidate-pool-v1', datasetSignature: 'dataset-sha256' }

    const first = await buildCandidatePool(query, accidents, rankers, options)
    const second = await buildCandidatePool(query, [...accidents].reverse(), rankers, options)

    expect(second).toEqual(first)
  })

  it('fails preparation when SBERT is missing or unavailable instead of silently falling back', async () => {
    const { query, accidents } = fixture()
    await expect(buildCandidatePool(query, accidents, {
      bm25: async () => [],
      structured: async () => []
    })).rejects.toThrow(/SBERT/i)

    await expect(buildCandidatePool(query, accidents, {
      bm25: async () => [],
      sbert: async () => { throw new Error('model unavailable') },
      structured: async () => []
    })).rejects.toThrow(/SBERT.*model unavailable/i)
  })

  it('fills controls by equipment, unit operation, and chemical process while reporting honest deficits', async () => {
    const query = accident('q-1', '火灾', '反应釜', { 单元操作: '蒸馏', 化工工艺: '氯化工艺' })
    const sameContext = [
      accident('exact-1', '爆炸', '反应釜'),
      accident('exact-2', '泄漏', '反应釜'),
      accident('unit-1', '爆炸', '塔器', { 单元操作: '蒸馏' }),
      accident('unit-2', '中毒窒息', '管道', { 单元操作: '蒸馏' }),
      accident('process-1', '爆炸', '储罐', { 化工工艺: '氯化工艺' }),
      accident('process-2', '泄漏', '泵', { 化工工艺: '氯化工艺' })
    ]
    const sameType = Array.from({ length: 4 }, (_, index) => accident(`same-type-${index}`, '火灾', `设备-${index}`))
    const negatives = Array.from({ length: 8 }, (_, index) => accident(`negative-${index}`, '其他', `负例设备-${index}`))
    const sparse = [query, ...sameContext, ...sameType, ...negatives]
    const rankers = { bm25: async () => [], sbert: async () => [], structured: async () => [] }

    const result = await buildCandidatePool(query, sparse, rankers, { seed: 20260713 })
    const contextControls = result.artifact.candidates
      .flatMap((item) => item.controlMatches.map((match) => ({ candidateId: item.candidateId, ...match })))
      .filter((item) => item.kind === 'same-context-different-type')

    expect(contextControls).toHaveLength(5)
    expect(contextControls.filter((item) => item.tier === 'exact-equipment')).toHaveLength(2)
    expect(contextControls.filter((item) => item.tier === 'same-unit-operation')).toHaveLength(2)
    expect(contextControls.filter((item) => item.tier === 'same-chemical-process')).toHaveLength(1)
    expect(result.manifest.controlDeficits).toMatchObject({
      'same-context-different-type': 0,
      'same-type-different-context': 1,
      'deterministic-negative': 0
    })
  })
})
