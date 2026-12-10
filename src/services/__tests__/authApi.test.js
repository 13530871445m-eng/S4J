import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  ApiError,
  apiBlob,
  apiJson,
  setCsrfToken,
  setUnauthorizedHandler
} from '../apiClient.js'
import * as authApi from '../authApi.js'

afterEach(() => {
  setCsrfToken('')
  setUnauthorizedHandler(null)
  vi.unstubAllGlobals()
})

function jsonResponse(body, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
    text: async () => JSON.stringify(body),
    blob: async () => new Blob([JSON.stringify(body)])
  }
}

describe('authenticated frontend API client', () => {
  it('includes credentials, preserves AbortSignal, and adds CSRF only to state changes', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)
    setCsrfToken('csrf-test-token')
    const controller = new AbortController()

    await apiJson('/workbench/overview', { signal: controller.signal })
    await apiJson('/workbench/analysis', {
      method: 'POST',
      signal: controller.signal,
      body: JSON.stringify({ accidentId: '28' })
    })

    expect(fetchMock.mock.calls[0][0]).toBe('/api/workbench/overview')
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'include', signal: controller.signal })
    expect(fetchMock.mock.calls[0][1].headers['X-CSRF-Token']).toBeUndefined()
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ credentials: 'include', signal: controller.signal })
    expect(fetchMock.mock.calls[1][1].headers['X-CSRF-Token']).toBe('csrf-test-token')
  })

  it('uses one structured ApiError and invokes the unauthorized callback on 401', async () => {
    const unauthorized = vi.fn()
    setUnauthorizedHandler(unauthorized)
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(
      { code: 'AUTH_REQUIRED', message: '请先登录。' },
      { ok: false, status: 401 }
    )))

    await expect(apiJson('/auth/me')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'AUTH_REQUIRED',
      message: '请先登录。'
    })
    await expect(apiJson('/auth/me')).rejects.toBeInstanceOf(ApiError)
    expect(unauthorized).toHaveBeenCalledTimes(2)
  })

  it('supports binary DOCX responses through the same authenticated boundary', async () => {
    const expected = new Blob(['docx-bytes'], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => expected.type },
      blob: async () => expected
    })))
    setCsrfToken('csrf-report')

    await expect(apiBlob('/workbench/report/docx', { method: 'POST', body: '{}' })).resolves.toBe(expected)
  })

  it('auth API never accepts a client-selected role', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      user: { id: 'user-1', username: 'analyst1', roleId: 'analyst' },
      permissions: ['workbench.read', 'analysis.run'],
      csrfToken: 'csrf-login'
    }))
    vi.stubGlobal('fetch', fetchMock)

    await authApi.login({ username: 'analyst1', password: 'Secret-Local-2026!', role: 'admin' })

    expect(fetchMock).toHaveBeenCalledWith('/api/auth/login', expect.objectContaining({
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify({ username: 'analyst1', password: 'Secret-Local-2026!' })
    }))
  })
})
