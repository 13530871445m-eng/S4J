// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const authApi = vi.hoisted(() => ({
  listUsers: vi.fn(),
  createUser: vi.fn(),
  updateUser: vi.fn(),
  resetPassword: vi.fn(),
  revokeSessions: vi.fn(),
  getCurrentSession: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  changePassword: vi.fn()
}))

vi.mock('@/services/authApi.js', () => authApi)
vi.mock('@/services/apiClient.js', () => ({
  setCsrfToken: vi.fn(),
  setUnauthorizedHandler: vi.fn()
}))

import { useAccount } from '@/stores/account.js'
import AdvancedToolsWorkspace from '../AdvancedToolsWorkspace.vue'
import UserManagementPanel from '../UserManagementPanel.vue'

const analyst = {
  id: 'user-2',
  username: 'analyst1',
  displayName: '分析人员',
  roleId: 'analyst',
  isActive: true,
  mustChangePassword: true
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  authApi.listUsers.mockResolvedValue({ items: [analyst] })
  authApi.updateUser.mockImplementation(async (_id, changes) => ({ user: { ...analyst, ...changes } }))
  authApi.resetPassword.mockResolvedValue({
    user: analyst,
    temporaryPassword: 'Temporary-Local-2026!'
  })
})

function authenticate(roleId, permissions) {
  const account = useAccount()
  account.applySession({
    user: { id: 'current', username: roleId, displayName: roleId, roleId },
    permissions,
    csrfToken: 'csrf'
  })
  return account
}

describe('administrator user management', () => {
  it('shows the user-management entry only when users.manage is granted', async () => {
    authenticate('viewer', ['workbench.read', 'validation.read'])
    const viewer = mount(AdvancedToolsWorkspace)
    expect(viewer.text()).not.toContain('用户管理')

    setActivePinia(createPinia())
    authenticate('admin', ['workbench.read', 'users.manage', 'system.manage', 'model.manage'])
    const admin = mount(AdvancedToolsWorkspace)
    expect(admin.text()).toContain('用户管理')
  })

  it('loads users and persists role and status changes through the server', async () => {
    authenticate('admin', ['users.manage'])
    const wrapper = mount(UserManagementPanel)
    await flushPromises()

    expect(wrapper.text()).toContain('analyst1')
    await wrapper.get('[data-testid="role-user-2"]').setValue('reviewer')
    await flushPromises()
    expect(authApi.updateUser).toHaveBeenCalledWith('user-2', { roleId: 'reviewer' })

    await wrapper.get('[data-testid="status-user-2"]').trigger('click')
    expect(authApi.updateUser).not.toHaveBeenCalledWith('user-2', { isActive: false })
    document.body.querySelector('[data-testid="s4j-confirm-accept"]').click()
    await flushPromises()
    expect(authApi.updateUser).toHaveBeenCalledWith('user-2', { isActive: false })
  })

  it('shows a reset password only once with an explicit copy warning', async () => {
    authenticate('admin', ['users.manage'])
    const wrapper = mount(UserManagementPanel)
    await flushPromises()
    await wrapper.get('[data-testid="reset-user-2"]').trigger('click')
    document.body.querySelector('[data-testid="s4j-confirm-accept"]').click()
    await flushPromises()

    expect(wrapper.text()).toContain('Temporary-Local-2026!')
    expect(wrapper.text()).toContain('仅本次显示')
    expect(wrapper.text()).toContain('请立即复制')
    expect(wrapper.html()).not.toMatch(/password_hash|password_salt|csrfToken|sessionToken/)
  })
})
