import { describe, expect, it, vi } from 'vitest'
import { apiJson } from '@/services/apiClient.js'
import { freezeValidationProject, getLatestValidationReport, getValidationRun, startValidationRun } from '../specialGasValidationApi.js'

vi.mock('@/services/apiClient.js', () => ({ apiJson: vi.fn() }))

describe('special gas validation API', () => {
  it('uses project and run identifiers for freeze, run and latest report endpoints', async () => {
    apiJson.mockResolvedValue({})
    await freezeValidationProject('project-1')
    await startValidationRun('project-1')
    await getValidationRun('run-1')
    await getLatestValidationReport('project-1')
    expect(apiJson).toHaveBeenNthCalledWith(1, '/domains/special-gas/validation/projects/project-1/freeze', { method: 'POST', body: '{}' })
    expect(apiJson).toHaveBeenNthCalledWith(2, '/domains/special-gas/validation/projects/project-1/runs', { method: 'POST', body: '{}' })
    expect(apiJson).toHaveBeenNthCalledWith(3, '/domains/special-gas/validation/runs/run-1')
    expect(apiJson).toHaveBeenNthCalledWith(4, '/domains/special-gas/validation/projects/project-1/reports/latest')
  })
})
