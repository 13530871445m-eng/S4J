import { defineStore } from 'pinia'

import * as authApi from '@/services/authApi.js'
import { setCsrfToken, setUnauthorizedHandler } from '@/services/apiClient.js'

const ROLE_LABELS = Object.freeze({
  admin: '管理员',
  analyst: '分析员',
  reviewer: '复核人员',
  viewer: '访客'
})

const LEGACY_PERMISSION_ALIASES = Object.freeze({
  'data.export': 'report.export',
  'panel.filter': 'workbench.read',
  'panel.rank': 'workbench.read',
  'panel.warning': 'workbench.read',
  'panel.riskDistribution': 'workbench.read',
  'panel.coupling': 'workbench.read',
  'panel.sensor': 'workbench.read',
  'panel.waterfall': 'workbench.read'
})

export const useAccount = defineStore('account', {
  state: () => ({
    user: null,
    permissions: [],
    csrfToken: '',
    expiresAt: null,
    bootstrapped: false,
    bootstrapPending: false,
    bootstrapError: ''
  }),

  getters: {
    isAuthenticated: (state) => Boolean(state.user),
    userName: (state) => state.user?.username || '',
    role: (state) => state.user?.roleId || 'viewer',
    roleLabel() {
      return ROLE_LABELS[this.role] || '访客'
    },
    mustChangePassword: (state) => Boolean(state.user?.mustChangePassword)
  },

  actions: {
    installClientHooks() {
      setUnauthorizedHandler(() => this.clearSession())
    },

    applySession(session = {}) {
      const user = session.user ? { ...session.user } : null
      if (user && session.mustChangePassword != null) {
        user.mustChangePassword = Boolean(session.mustChangePassword)
      }
      this.user = user
      this.permissions = Array.isArray(session.permissions) ? [...session.permissions] : []
      this.csrfToken = String(session.csrfToken || '')
      this.expiresAt = session.expiresAt || null
      setCsrfToken(this.csrfToken)
    },

    clearSession() {
      this.user = null
      this.permissions = []
      this.csrfToken = ''
      this.expiresAt = null
      setCsrfToken('')
    },

    async bootstrap() {
      this.installClientHooks()
      this.bootstrapPending = true
      this.bootstrapError = ''
      try {
        const session = await authApi.getCurrentSession()
        this.applySession(session)
        return true
      } catch (error) {
        this.clearSession()
        if (error?.status !== 401) this.bootstrapError = error?.message || '无法连接后端服务。'
        return false
      } finally {
        this.bootstrapPending = false
        this.bootstrapped = true
      }
    },

    async login(payload = {}) {
      this.installClientHooks()
      const session = await authApi.login({
        username: String(payload.username ?? payload.userName ?? '').trim(),
        password: String(payload.password || '')
      })
      this.applySession(session)
      this.bootstrapped = true
      this.bootstrapError = ''
      return session
    },

    async logout() {
      try {
        await authApi.logout()
      } finally {
        this.clearSession()
        this.bootstrapped = true
      }
    },

    async changePassword(payload) {
      await authApi.changePassword(payload)
      this.clearSession()
      this.bootstrapped = true
    },

    hasPermission(permissionKey) {
      const key = String(permissionKey || '')
      if (this.permissions.includes(key)) return true
      const serverPermission = LEGACY_PERMISSION_ALIASES[key]
      return Boolean(serverPermission && this.permissions.includes(serverPermission))
    }
  }
})

export const useAccountStore = useAccount
