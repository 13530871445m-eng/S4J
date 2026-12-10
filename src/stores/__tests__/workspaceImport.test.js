import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('xlsx', () => ({
  read: vi.fn(() => ({ SheetNames: ['Sheet1'], Sheets: { Sheet1: {} } })),
  utils: { sheet_to_json: vi.fn(() => [{ id: 1, 事故名称: '测试事故' }]) }
}))
vi.mock('@/services/backendApi.js', () => ({ importAccidents: vi.fn() }))

import { importAccidents } from '@/services/backendApi.js'
import { useWorkspaceImportStore } from '../workspaceImport.js'

describe('workspace import store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('keeps loading, error and result state explicit around a dynamic XLSX import', async () => {
    importAccidents.mockResolvedValue({ ok: true, count: 1 })
    const store = useWorkspaceImportStore()
    const result = await store.importFile({ name: 'fixture.xlsx', arrayBuffer: async () => new ArrayBuffer(4) })
    expect(result).toMatchObject({ ok: true, count: 1 })
    expect(store.loading).toBe(false)
    expect(store.error).toBe('')
    expect(store.result).toEqual({ ok: true, count: 1 })
    expect(importAccidents).toHaveBeenCalledWith([{ id: 1, 事故名称: '测试事故' }], 'fixture.xlsx')
  })
})
