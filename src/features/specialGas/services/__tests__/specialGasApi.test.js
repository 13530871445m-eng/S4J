import { describe, expect, it, vi } from 'vitest'
import { apiJson } from '@/services/apiClient.js'
import { startAnalysisRun } from '../specialGasApi.js'

vi.mock('@/services/apiClient.js', () => ({
  apiJson: vi.fn(),
  apiBlob: vi.fn()
}))

describe('special gas API', () => {
  it('uses the domain API prefix and sends only scenarioId to the run endpoint', async () => {
    apiJson.mockResolvedValue({ run: { id: 'run-1', status: 'running' } })
    await startAnalysisRun('scenario-1')
    expect(apiJson).toHaveBeenCalledWith('/domains/special-gas/analysis-runs', {
      method: 'POST',
      body: JSON.stringify({ scenarioId: 'scenario-1' })
    })
  })
})

