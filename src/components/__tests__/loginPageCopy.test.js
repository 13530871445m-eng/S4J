import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const componentPath = path.resolve(process.cwd(), 'src/components/login_Page.vue')
const source = fs.readFileSync(componentPath, 'utf8')

describe('login page workspace copy', () => {
  it('uses direct workspace wording without sample preload messaging', () => {
    expect(source).toContain('登录工作台')
    expect(source).toContain('用户名')
    expect(source).toContain('密码')
    expect(source).toContain('账号权限由服务端分配')
    expect(source).not.toContain('权限等级')
    expect(source).not.toContain('roleOptions')
    expect(source).not.toContain('内置工作台样本')
    expect(source).not.toContain('角色选择登录')
    expect(source).not.toContain('用于演示不同角色下的功能边界')
    expect(source).not.toContain('进入演示')
    expect(source).not.toContain('演示模式')
    expect(source).not.toMatch(/比赛|竞赛|大赛|参赛/)
  })
})
