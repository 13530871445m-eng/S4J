import { afterEach, describe, expect, it, vi } from 'vitest'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const apiUrl = new URL('../workbenchApi.js', import.meta.url)

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('workbench API client', () => {
  it('sends filters, analysis ids and AbortController signals to the server', async () => {
    expect(existsSync(fileURLToPath(apiUrl))).toBe(true)
    if (!existsSync(fileURLToPath(apiUrl))) return
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ groups: [] }) }))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchWorkbenchOverview, startWorkbenchAnalysis } = await import(apiUrl.href)
    const controller = new AbortController()

    await fetchWorkbenchOverview({ accidentType: '爆炸', equipment: '反应釜' }, { signal: controller.signal })
    await startWorkbenchAnalysis('28', { signal: controller.signal })

    expect(fetchMock.mock.calls[0][0]).toContain('/api/workbench/overview?')
    expect(fetchMock.mock.calls[0][0]).toContain('%E7%88%86%E7%82%B8')
    expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal)
    expect(fetchMock.mock.calls[1]).toMatchObject([
      '/api/workbench/analysis',
      { method: 'POST', signal: controller.signal, body: JSON.stringify({ accidentId: '28' }) }
    ])
  })

  it('polls only until ready and stops immediately when aborted', async () => {
    expect(existsSync(fileURLToPath(apiUrl))).toBe(true)
    if (!existsSync(fileURLToPath(apiUrl))) return
    vi.useFakeTimers()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ status: 'pending' }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ status: 'ready', bundle: { accident: { id: '28' } } }) })
    vi.stubGlobal('fetch', fetchMock)
    const { pollWorkbenchAnalysis } = await import(apiUrl.href)
    const controller = new AbortController()
    const updates = []
    const promise = pollWorkbenchAnalysis('28', {
      signal: controller.signal,
      intervalMs: 20,
      onUpdate: (value) => updates.push(value.status)
    })

    await vi.advanceTimersByTimeAsync(25)
    await expect(promise).resolves.toMatchObject({ status: 'ready' })
    expect(updates).toEqual(['pending', 'ready'])

    const aborted = new AbortController()
    aborted.abort()
    await expect(pollWorkbenchAnalysis('29', { signal: aborted.signal, intervalMs: 20 })).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('sends the previous revision on the next status poll', async () => {
    vi.useFakeTimers()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ status: 'pending', revision: 'base:base_ready:1' }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ status: 'pending', revision: 'base:base_ready:1', unchanged: true }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ status: 'ready', revision: 'deep:ready:2', bundle: { accident: { id: '28' } } }) })
    vi.stubGlobal('fetch', fetchMock)
    const { pollWorkbenchAnalysis } = await import(apiUrl.href)

    const promise = pollWorkbenchAnalysis('28', { intervalMs: 20, onUpdate: () => {} })
    await vi.advanceTimersByTimeAsync(50)

    await expect(promise).resolves.toMatchObject({ status: 'ready' })
    expect(fetchMock.mock.calls[1][0]).toContain('revision=base%3Abase_ready%3A1')
    expect(fetchMock.mock.calls[2][0]).toContain('revision=base%3Abase_ready%3A1')
  })
})
