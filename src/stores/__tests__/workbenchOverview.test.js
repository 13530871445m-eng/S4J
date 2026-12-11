import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

vi.mock('@/services/workbenchApi.js', () => ({
  fetchWorkbenchOverview: vi.fn(),
  fetchWorkbenchAccidents: vi.fn()
}))

import { fetchWorkbenchAccidents, fetchWorkbenchOverview } from '@/services/workbenchApi.js'

const storeUrl = new URL('../workbenchOverview.js', import.meta.url)

describe('workbench overview store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('loads groups then switches to a server-paged accident list', async () => {
    fetchWorkbenchOverview.mockResolvedValue({
      groups: [{ accidentType: '爆炸', count: 2 }],
      historicalRisk: { sampleCount: 516, riskDistribution: [] }
    })
    fetchWorkbenchAccidents.mockResolvedValue({ items: [{ id: '28', accidentName: '事故 28' }], nextCursor: '1', total: 2 })
    expect(existsSync(fileURLToPath(storeUrl))).toBe(true)
    if (!existsSync(fileURLToPath(storeUrl))) return
    const { useWorkbenchOverview } = await import(storeUrl.href)
    const store = useWorkbenchOverview()

    await store.loadOverview()
    await store.selectAccidentType('爆炸')

    expect(store.groups).toHaveLength(1)
    expect(store.historicalRisk.sampleCount).toBe(516)
    expect(fetchWorkbenchAccidents).toHaveBeenCalledWith(
      expect.objectContaining({ accidentType: '爆炸', limit: 50 }),
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    )
    expect(store.accidents).toEqual([{ id: '28', accidentName: '事故 28' }])
    expect(store.nextCursor).toBe('1')

    await store.loadOverview()
    expect(fetchWorkbenchOverview).toHaveBeenCalledTimes(1)
    await store.loadOverview({ accidentType: '泄漏' })
    expect(fetchWorkbenchOverview).toHaveBeenCalledTimes(2)
  })
})
