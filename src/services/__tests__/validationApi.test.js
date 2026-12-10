import { beforeEach, describe, expect, it, vi } from 'vitest'

const apiJson = vi.hoisted(() => vi.fn())

vi.mock('../apiClient.js', () => ({ apiJson }))

import {
  createValidationProject,
  freezeValidationProject,
  getValidationReport,
  getValidationReviewPacket,
  listValidationProjects,
  listValidationReviewCases,
  releaseValidationReport,
  runValidationProject,
  saveValidationReviewDecision
} from '../validationApi.js'

describe('validation API client', () => {
  beforeEach(() => apiJson.mockReset().mockResolvedValue({ ok: true }))

  it('uses the authenticated validation route contract with encoded identifiers', async () => {
    await listValidationProjects()
    await listValidationReviewCases('project/一')
    await getValidationReviewPacket('project/一', 'case/二')
    await saveValidationReviewDecision('project/一', {
      caseId: 'case/二', decision: 'accept-a', rationale: '证据一致。'
    })
    await createValidationProject({ id: 'new' })
    await freezeValidationProject('project/一', { confirm: true })
    await runValidationProject('project/一', { thresholds: {} })
    await getValidationReport('report/一')
    await releaseValidationReport('report/一', { confirm: true })

    expect(apiJson.mock.calls).toEqual([
      ['/validation/projects'],
      ['/validation/projects/project%2F%E4%B8%80/cases'],
      ['/validation/projects/project%2F%E4%B8%80/cases/case%2F%E4%BA%8C'],
      ['/validation/projects/project%2F%E4%B8%80/reviews', {
        method: 'POST',
        body: JSON.stringify({ caseId: 'case/二', decision: 'accept-a', rationale: '证据一致。' })
      }],
      ['/validation/projects', { method: 'POST', body: JSON.stringify({ id: 'new' }) }],
      ['/validation/projects/project%2F%E4%B8%80/freeze', { method: 'POST', body: JSON.stringify({ confirm: true }) }],
      ['/validation/projects/project%2F%E4%B8%80/run', { method: 'POST', body: JSON.stringify({ thresholds: {} }) }],
      ['/validation/reports/report%2F%E4%B8%80'],
      ['/validation/reports/report%2F%E4%B8%80/release', { method: 'POST', body: JSON.stringify({ confirm: true }) }]
    ])
  })
})
