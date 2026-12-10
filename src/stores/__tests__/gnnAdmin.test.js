import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/services/backendApi.js', () => ({
  fetchGnnDependencies: vi.fn(),
  startGnnTraining: vi.fn(),
  fetchGnnRuns: vi.fn(),
  fetchGnnRun: vi.fn()
}))

import { fetchGnnDependencies, fetchGnnRun, fetchGnnRuns, startGnnTraining } from '@/services/backendApi.js'
import { useGnnAdminStore } from '../gnnAdmin.js'

describe('GNN admin store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('tracks dependency, run and detail state through explicit actions', async () => {
    fetchGnnDependencies.mockResolvedValue({ missing: [] })
    fetchGnnRuns.mockResolvedValue({ items: [{ runId: 'run-1', status: 'completed' }] })
    fetchGnnRun.mockResolvedValue({ run: { runId: 'run-1', status: 'completed' } })
    startGnnTraining.mockResolvedValue({ runId: 'run-2', status: 'running' })
    const store = useGnnAdminStore()
    await store.load()
    await store.loadRun('run-1')
    await expect(store.start({ syntheticCount: 10 })).resolves.toMatchObject({ runId: 'run-2' })
    expect(store.loading).toBe(false)
    expect(store.error).toBe('')
    expect(store.runs).toHaveLength(1)
    expect(store.run.runId).toBe('run-2')
  })
})
