import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const authApi = vi.hoisted(() => ({
  getCurrentSession: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  changePassword: vi.fn()
}))
const apiClient = vi.hoisted(() => ({
  setCsrfToken: vi.fn(),
  setUnauthorizedHandler: vi.fn()
}))

vi.mock('@/services/authApi.js', () => authApi)
vi.mock('@/services/apiClient.js', () => apiClient)

import { useAccount } from '../account.js'

const session = {
  user: {
    id: 'user-1',
    username: 'analyst1',
    displayName: '分析人员',
    roleId: 'analyst',
    mustChangePassword: false
  },
  permissions: ['workbench.read', 'analysis.run', 'report.export'],
  csrfToken: 'csrf-session',
  expiresAt: '2026-07-13T08:00:00.000Z',
  mustChangePassword: false
}

function memoryStorage() {
  const values = new Map()
  return {
    clear: () => values.clear(),
    getItem: (key) => values.get(String(key)) ?? null,
    removeItem: (key) => values.delete(String(key)),
    setItem: (key, value) => values.set(String(key), String(value))
  }
}

beforeEach(() => {
  vi.stubGlobal('sessionStorage', memoryStorage())
  setActivePinia(createPinia())
  sessionStorage.clear()
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('real account session store', () => {
  it('ignores persisted fake authentication and starts unauthenticated', () => {
    sessionStorage.setItem('s4j-account-session', JSON.stringify({
      userName: 'fake-admin',
      role: 'admin',
      isAuthenticated: true
    }))

    const account = useAccount()

    expect(account.isAuthenticated).toBe(false)
    expect(account.user).toBeNull()
    expect(account.permissions).toEqual([])
  })

  it('bootstraps exclusively from /api/auth/me and installs the returned CSRF token', async () => {
    authApi.getCurrentSession.mockResolvedValue(session)
    const account = useAccount()

    await expect(account.bootstrap()).resolves.toBe(true)

    expect(authApi.getCurrentSession).toHaveBeenCalledOnce()
    expect(account.user).toEqual(session.user)
    expect(account.permissions).toEqual(session.permissions)
    expect(account.isAuthenticated).toBe(true)
    expect(account.bootstrapped).toBe(true)
    expect(apiClient.setCsrfToken).toHaveBeenCalledWith('csrf-session')
  })

  it('ignores a role supplied by the client and trusts server-returned permissions', async () => {
    authApi.login.mockResolvedValue(session)
    const account = useAccount()

    await account.login({
      userName: 'analyst1',
      password: 'Secret-Local-2026!',
      role: 'admin'
    })

    expect(authApi.login).toHaveBeenCalledWith({
      username: 'analyst1',
      password: 'Secret-Local-2026!'
    })
    expect(account.role).toBe('analyst')
    expect(account.hasPermission('analysis.run')).toBe(true)
    expect(account.hasPermission('users.manage')).toBe(false)
  })

  it('logs out on the server before clearing all local session material', async () => {
    authApi.login.mockResolvedValue(session)
    authApi.logout.mockResolvedValue({ ok: true })
    const account = useAccount()
    await account.login({ userName: 'analyst1', password: 'Secret-Local-2026!' })

    await account.logout()

    expect(authApi.logout).toHaveBeenCalledOnce()
    expect(account.isAuthenticated).toBe(false)
    expect(account.user).toBeNull()
    expect(account.csrfToken).toBe('')
    expect(apiClient.setCsrfToken).toHaveBeenLastCalledWith('')
  })
})
