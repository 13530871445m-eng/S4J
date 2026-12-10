import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/services/backendApi.js', () => ({
  fetchAiConfig: vi.fn(),
  updateAiConfig: vi.fn()
}))

import { fetchAiConfig, updateAiConfig } from '@/services/backendApi.js'
import { useAiSettingsStore } from '../aiSettings.js'

describe('AI settings store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('loads and saves configuration without importing visData', async () => {
    fetchAiConfig.mockResolvedValue({ provider: 'openai', model: 'fixture' })
    updateAiConfig.mockResolvedValue({ provider: 'openai', model: 'next' })
    const store = useAiSettingsStore()
    await store.load()
    expect(store.config).toEqual({ provider: 'openai', model: 'fixture' })
    await expect(store.save({ model: 'next' })).resolves.toEqual({ provider: 'openai', model: 'next' })
    expect(store.loading).toBe(false)
    expect(store.error).toBe('')
    expect(updateAiConfig).toHaveBeenCalledWith({ model: 'next' })
  })
})
