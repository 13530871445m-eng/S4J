import { describe, expect, it } from 'vitest'

import { createCandidateArtifactSet } from '../validation/candidatePreparation.js'
import { createBlindRoundExport } from '../validation/roundExport.js'

function accident(id, accidentType, equipment, overrides = {}) {
  return {
    id,
    事故名称: overrides.事故名称 || `${accidentType}事故${id}`,
    时间: overrides.时间 || `2026-02-${String(Number(String(id).replace(/\D/g, '')) % 28 + 1).padStart(2, '0')}`,
    涉事单位: overrides.涉事单位 || `单位${id}`,
    事故类型: accidentType,
    工艺设备: equipment,
    直接原因: overrides.直接原因 || '设备或作业异常',
    间接原因: overrides.间接原因 || '现场管理不足',
    ...overrides
  }
}

function fixture() {
  const query = accident('q', '火灾', '反应釜', { 事故名称: '反应釜火灾' })
  const sameType = Array.from({ length: 6 }, (_, index) => accident(`st-${index}`, '火灾', `储罐${index}`))
  const sameContext = Array.from({ length: 6 }, (_, index) => accident(`sc-${index}`, index % 2 ? '泄漏' : '爆炸', '反应釜'))
  const negatives = Array.from({ length: 8 }, (_, index) => accident(`n-${index}`, '中毒窒息', `管道${index}`))
  return { query, accidents: [query, ...sameType, ...sameContext, ...negatives] }
}

describe('validation candidate preparation and blind export', () => {
  it('creates deterministic, hashed candidate artifacts for every selected case', async () => {
    const { query, accidents } = fixture()
    const rankers = {
      bm25: async () => [{ id: 'st-0', score: 0.8 }],
      sbert: async () => [{ id: 'sc-0', score: 0.9 }],
      structured: async () => [{ id: 'st-0', score: 1 }]
    }
    const options = {
      projectId: 'project-1',
      expectedCaseCount: 1,
      seed: 20260713,
      algorithmVersion: 'candidate-pool-v1',
      featureSchemaVersion: 'retrieval-trace-feature-v1',
      datasetSignature: 'dataset-signature',
      rankerVersions: { bm25: 'bm25-v2', sbert: 'sbert-v1', structured: 'structured-v1' }
    }

    const first = await createCandidateArtifactSet([{ caseId: 'q', accident: query }], accidents, rankers, options)
    const second = await createCandidateArtifactSet([{ caseId: 'q', accident: query }], [...accidents].reverse(), rankers, options)

    expect(second).toEqual(first)
    expect(first.manifest).toMatchObject({
      schemaVersion: 'validation-candidate-artifacts-v1',
      projectId: 'project-1',
      caseCount: 1,
      algorithmVersion: 'candidate-pool-v1',
      datasetSignature: 'dataset-signature'
    })
    expect(first.manifest.artifactHash).toMatch(/^[a-f0-9]{64}$/)
    expect(first.cases[0].candidatePool.artifact.candidates.length).toBeGreaterThanOrEqual(15)
  })

  it('exports blind JSONL separately from the private anonymous-id map', async () => {
    const { query, accidents } = fixture()
    const rankers = { bm25: async () => [], sbert: async () => [], structured: async () => [] }
    const prepared = await createCandidateArtifactSet([{ caseId: 'q', accident: query }], accidents, rankers, {
      projectId: 'project-1', expectedCaseCount: 1, seed: 20260713
    })

    const roundA = createBlindRoundExport(prepared.cases, { projectId: 'project-1', round: 'a' })
    const roundB = createBlindRoundExport(prepared.cases, { projectId: 'project-1', round: 'b' })
    const packetA = JSON.parse(roundA.inputJsonl.trim())
    const packetB = JSON.parse(roundB.inputJsonl.trim())
    const privateMap = JSON.parse(roundA.privateMapJsonl.trim())

    expect(roundA.manifest).toMatchObject({ projectId: 'project-1', round: 'a', caseCount: 1 })
    expect(roundA.manifest.inputHash).toMatch(/^[a-f0-9]{64}$/)
    expect(roundA.manifest.privateMapHash).toMatch(/^[a-f0-9]{64}$/)
    expect(packetA.candidates.every((item) => /^C\d{3}$/.test(item.candidateId))).toBe(true)
    expect(Object.keys(privateMap.candidateMap)).toEqual(packetA.candidates.map((item) => item.candidateId))
    expect(packetA.candidates.map((item) => item.fields)).not.toEqual(packetB.candidates.map((item) => item.fields))
    expect(roundA.inputJsonl).not.toMatch(/similarity|score|rank|candidateSource|algorithmOutput/i)
    expect(roundA.inputJsonl).not.toContain('privateMap')
  })
})
