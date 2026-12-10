// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const authApi = vi.hoisted(() => ({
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

import LoginPage from '../login_Page.vue'

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('real login page', () => {
  it('shows readable native account controls without any client role selector', () => {
    const wrapper = mount(LoginPage)

    expect(wrapper.find('label[for="login-username"]').text()).toBe('用户名')
    expect(wrapper.find('label[for="login-password"]').text()).toBe('密码')
    expect(wrapper.find('input#login-username').attributes('autocomplete')).toBe('username')
    expect(wrapper.find('input#login-password').attributes('autocomplete')).toBe('current-password')
    expect(wrapper.find('select').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('权限等级')
    expect(wrapper.text()).toContain('账号权限由服务端分配')
  })

  it('keeps entered credentials visible after the server rejects the login', async () => {
    authApi.login.mockRejectedValue(Object.assign(new Error('用户名或密码不正确。'), { status: 401 }))
    const wrapper = mount(LoginPage)
    const username = wrapper.find('input#login-username')
    const password = wrapper.find('input#login-password')
    await username.setValue('analyst1')
    await password.setValue('Wrong-Local-2026!')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(authApi.login).toHaveBeenCalledWith({
      username: 'analyst1',
      password: 'Wrong-Local-2026!'
    })
    expect(username.element.value).toBe('analyst1')
    expect(password.element.value).toBe('Wrong-Local-2026!')
    expect(wrapper.get('[role="alert"]').text()).toContain('用户名或密码不正确。')
  })

  it('places forced password change before the workbench in the app gate', async () => {
    const source = await import('node:fs/promises').then(({ readFile }) => readFile('src/App.vue', 'utf8'))
    const changePassword = source.indexOf('ChangePasswordPanel')
    const workbenchPage = source.indexOf('<WorkbenchPage v-else')
    expect(changePassword).toBeGreaterThan(-1)
    expect(source).toContain('account.mustChangePassword')
    expect(workbenchPage).toBeGreaterThan(changePassword)
  })
})
