import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('login page accessibility and dark theme', () => {
  it('boots without a UI framework stylesheet and avoids legacy framework wiring', () => {
    const source = readFileSync('src/main.js', 'utf8')
    expect(source).not.toMatch(/quasar|arco-theme|element-plus|@arco-design/)
    expect(source).toContain("import './styles/design-tokens.css'")
  })

  it('keeps data import and heavy workbench preload out of login', () => {
    const source = readFileSync('src/components/login_Page.vue', 'utf8')
    expect(source).not.toMatch(/import-block|fetchDataFromExcel|ensureDemoPreload|fetchWorkbenchOverview|\.xlsx/)
    expect(source).toMatch(/for="login-username"/)
    expect(source).toMatch(/for="login-password"/)
    expect(source).not.toMatch(/login-role|a-select|权限等级/)
    expect(source).toContain('autocomplete="username"')
    expect(source).toContain('autocomplete="current-password"')
  })

  it('defines readable control and text tokens plus native dark text color', () => {
    const tokens = readFileSync('src/styles/design-tokens.css', 'utf8')
    const theme = readFileSync('src/styles/dark-theme.css', 'utf8')
    expect(tokens).toContain('--s4j-font-body: 14px')
    expect(tokens).toContain('--s4j-font-assist: 13px')
    expect(tokens).toContain('--s4j-control-height: 40px')
    expect(theme).toContain('color-scheme: dark')
    expect(theme).toContain('color: var(--s4j-text-primary)')
    expect(theme).not.toContain('.q-')
  })
})
