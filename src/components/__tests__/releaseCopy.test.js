import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const projectRoot = process.cwd()

const readText = (relativePath) => fs.readFileSync(path.resolve(projectRoot, relativePath), 'utf8')

describe('release package copy', () => {
  it('pins the workspace package version to v2.1.0', () => {
    const packageJson = JSON.parse(readText('package.json'))
    const packageLock = JSON.parse(readText('package-lock.json'))

    expect(packageJson.version).toBe('2.1.0')
    expect(packageLock.version).toBe('2.1.0')
    expect(packageLock.packages[''].version).toBe('2.1.0')
  })

  it('uses workspace wording in the bundled runtime readme', () => {
    const readmePath = path.resolve(projectRoot, 'README.md')
    const source = fs.readFileSync(readmePath, 'utf8')

    expect(source).toContain('S4J 运行工作台包')
    expect(source).toContain('Start-S4J-Workspace.bat')
    expect(source).toContain('Stop-S4J-Workspace.bat')
    expect(source).toContain('工作台')
    expect(source).not.toMatch(/比赛|竞赛|参赛|答辩|角色选择登录|演示模式/)
  })

  it('ships workspace launcher names instead of demo launcher names', () => {
    const workspaceStart = path.resolve(projectRoot, 'Start-S4J-Workspace.bat')
    const workspaceStop = path.resolve(projectRoot, 'Stop-S4J-Workspace.bat')
    const demoStart = path.resolve(projectRoot, 'Start-S4J-Demo.bat')
    const demoStop = path.resolve(projectRoot, 'Stop-S4J-Demo.bat')

    expect(fs.existsSync(workspaceStart)).toBe(true)
    expect(fs.existsSync(workspaceStop)).toBe(true)
    expect(fs.existsSync(demoStart)).toBe(false)
    expect(fs.existsSync(demoStop)).toBe(false)
  })
})
