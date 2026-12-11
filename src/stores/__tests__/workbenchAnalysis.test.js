import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

vi.mock('@/services/workbenchApi.js', () => ({
  startWorkbenchAnalysis: vi.fn(),
  pollWorkbenchAnalysis: vi.fn()
}))

import { pollWorkbenchAnalysis, startWorkbenchAnalysis } from '@/services/workbenchApi.js'

const storeUrl = new URL('../workbenchAnalysis.js', import.meta.url)

async function createStore() {
  expect(existsSync(fileURLToPath(storeUrl))).toBe(true)
  if (!existsSync(fileURLToPath(storeUrl))) return null
  const { useWorkbenchAnalysis } = await import(storeUrl.href)
  return useWorkbenchAnalysis()
}

const completeBundle = (id, deepStatus = 'pending') => ({
  accident: { id: String(id) },
  analysis: { status: 'ready' },
  warning: { status: 'normal' },
  trace: { status: 'ok', graph: { nodes: [], edges: [] } },
  prediction: { status: 'ok' },
  occurrenceRisk: { status: 'disabled' },
  limitations: ['结果需结合现场资料复核。'],
  deepVerification: { status: deepStatus, source: deepStatus === 'ready' ? 'python' : 'python' },
  meta: { source: deepStatus === 'ready' ? 'python' : 'node', fallback: false }
})

describe('workbench analysis store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('requires occurrence risk and limitations in every publishable bundle', async () => {
    const { isCompleteWorkbenchBundle } = await import(storeUrl.href)
    expect(isCompleteWorkbenchBundle(completeBundle(28))).toBe(true)
    const { occurrenceRisk, limitations, ...incomplete } = completeBundle(28)
    expect(occurrenceRisk.status).toBe('disabled')
    expect(limitations).toHaveLength(1)
    expect(isCompleteWorkbenchBundle(incomplete)).toBe(false)
  })

  it('commits a complete base bundle and replaces it after deep verification', async () => {
    const base = completeBundle(28)
    const verified = completeBundle(28, 'ready')
    startWorkbenchAnalysis.mockResolvedValue({ status: 'base_ready', bundle: base })
    pollWorkbenchAnalysis.mockResolvedValue({ status: 'ready', bundle: verified })
    const store = await createStore()
    if (!store) return

    await store.analyzeAccident('28')
    await store.waitForDeepVerification()

    expect(store.bundle).toEqual(verified)
    expect(store.deepStatus).toBe('ready')
    expect(store.loading).toBe(false)
  })

  it('keeps the visible bundle when a poll says the revision is unchanged', async () => {
    const base = completeBundle(28)
    const verified = completeBundle(28, 'ready')
    startWorkbenchAnalysis.mockResolvedValue({ status: 'base_ready', bundle: base })
    const store = await createStore()
    if (!store) return
    let duringUnchanged = null
    pollWorkbenchAnalysis.mockImplementation(async (_accidentId, options) => {
      options.onUpdate({ status: 'pending', revision: 'base:1', bundle: base })
      options.onUpdate({ status: 'pending', revision: 'base:1', unchanged: true })
      duringUnchanged = store.bundle
      return { status: 'ready', revision: 'deep:2', bundle: verified }
    })

    await store.analyzeAccident('28')
    await store.waitForDeepVerification()

    expect(duringUnchanged).toEqual(base)
    expect(store.bundle).toEqual(verified)
  })

  it('prevents an older accident response from overwriting the latest selection', async () => {
    let resolveOld
    startWorkbenchAnalysis
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve }))
      .mockResolvedValueOnce({ status: 'ready', bundle: completeBundle(29, 'ready') })
    const store = await createStore()
    if (!store) return

    const oldRequest = store.analyzeAccident('28')
    await store.analyzeAccident('29')
    resolveOld({ status: 'ready', bundle: completeBundle(28, 'ready') })
    await oldRequest

    expect(store.selectedAccidentId).toBe('29')
    expect(store.bundle.accident.id).toBe('29')
  })

  it('ignores a late partial polling result from the previously selected accident', async () => {
    let resolveOldPoll
    startWorkbenchAnalysis
      .mockResolvedValueOnce({ status: 'base_ready', bundle: completeBundle(28) })
      .mockResolvedValueOnce({ status: 'ready', bundle: completeBundle(29, 'ready') })
    pollWorkbenchAnalysis.mockImplementationOnce(() => new Promise((resolve) => { resolveOldPoll = resolve }))
    const store = await createStore()
    if (!store) return

    await store.analyzeAccident('28')
    await store.analyzeAccident('29')
    resolveOldPoll({ status: 'partial', bundle: { ...completeBundle(28), meta: { resultStatus: 'partial' } } })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(store.selectedAccidentId).toBe('29')
    expect(store.bundle.accident.id).toBe('29')
  })

  it('does not publish a partial four-result bundle', async () => {
    startWorkbenchAnalysis.mockResolvedValue({
      status: 'ready',
      bundle: { accident: { id: '28' }, analysis: {}, warning: {}, trace: {} }
    })
    const store = await createStore()
    if (!store) return

    await expect(store.analyzeAccident('28')).rejects.toThrow('分析包不完整')
    expect(store.bundle).toBeNull()
  })

  it('loads the explicitly labelled fallback only for a backend connection failure', async () => {
    startWorkbenchAnalysis.mockRejectedValue(new Error('无法连接工作台后端，请确认服务已启动。'))
    const store = await createStore()
    if (!store) return
    const fallbackAccident = { id: '28', accidentName: '离线事故', accidentType: '爆炸', riskLevel: '重大风险', deaths: 2, injuries: 1, equipment: '反应釜' }

    const result = await store.analyzeAccident('28', { fallbackAccident })

    expect(result.status).toBe('fallback')
    expect(store.bundle.meta.source).toBe('local-fallback')
    expect(store.bundle.meta.calibration.qualified).toBe(false)
    expect(store.deepStatus).toBe('fallback')
    expect(store.bundle.warning.snapshot.sourceType).toBe('simulation')
    expect(store.bundle.occurrenceRisk.status).toBe('disabled')
    expect(store.bundle.limitations).toEqual(expect.any(Array))
    expect(JSON.stringify(store.bundle)).not.toMatch(/confidence/i)
  })
})
