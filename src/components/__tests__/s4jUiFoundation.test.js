import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()

function walkVue(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '__tests__') continue
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) walkVue(p, out)
    else if (entry.name.endsWith('.vue')) out.push(p)
  }
  return out
}

describe('S4J UI foundation', () => {
  it('defines shared design tokens and four initial UI primitives', () => {
    const tokenPath = path.join(root, 'src/styles/design-tokens.css')
    expect(existsSync(tokenPath)).toBe(true)
    if (!existsSync(tokenPath)) return
    const tokens = readFileSync(tokenPath, 'utf8')
    expect(tokens).toContain('--s4j-bg: #1c1b1a')
    expect(tokens).toContain('--s4j-accent: #e06638')
    expect(tokens).toContain('[data-theme=\'light\']')
    expect(tokens).toContain('prefers-reduced-motion')

    for (const name of ['S4jCard.vue', 'S4jButton.vue', 'S4jDrawer.vue', 'S4jStatus.vue']) {
      expect(existsSync(path.join(root, 'src/components/ui', name))).toBe(true)
    }
  })

  it('does not globally register all Arco, Element Plus or icon packs', () => {
    const main = readFileSync(path.join(root, 'src/main.js'), 'utf8')
    expect(main).not.toContain("import ElementPlus from 'element-plus'")
    expect(main).not.toContain("import ArcoVue from '@arco-design/web-vue'")
    expect(main).not.toContain("import ArcoVueIcon from '@arco-design/web-vue/es/icon'")
    expect(main).not.toContain('fontawesome-v6')
    expect(main).not.toContain('bootstrap-icons')
    expect(main).not.toMatch(/for \(const component of \[[^\]]*InputPassword/)
  })

  it('uses one compatibility UI framework and readable shared controls', () => {
    const main = readFileSync(path.join(root, 'src/main.js'), 'utf8')
    const button = readFileSync(path.join(root, 'src/components/ui/S4jButton.vue'), 'utf8')
    const status = readFileSync(path.join(root, 'src/components/ui/S4jStatus.vue'), 'utf8')

    expect(main).not.toContain('@arco-design/web-vue')
    expect(main).not.toContain('arco-theme')
    expect(button).toContain('min-height:44px')
    expect(status).toContain('font-size:13px')
  })

  it('provides the science icon used by the special-gas navigation item', () => {
    const iconSource = readFileSync(path.join(root, 'src/components/AppInlineIcon.vue'), 'utf8')
    expect(iconSource).toContain('science:')
  })

  it('keeps high-risk color literals out of active component styles (token blacklist)', () => {
    const offenders = []
    // 阶段 4 升级：旧青绿/蓝系高危字面量整批禁入（tokens v2 后的回归防线）
    const blacklist = [
      [/#5eead4/i, '#5eead4 → 请用 var(--s4j-accent-soft)'],
      [/rgba\(\s*148\s*,\s*163\s*,\s*184/i, 'rgba(148,163,184,·) → 请用 --s4j-border*/--s4j-surface-overlay* 分档 token'],
      [/#14b8a6/i, '#14b8a6 → 请用 var(--s4j-accent)'],
      [/#2dd4bf/i, '#2dd4bf → 请用 var(--s4j-accent-hover)'],
      [/rgba\(\s*20\s*,\s*184\s*,\s*166/i, 'rgba(20,184,166,·) → 请用 var(--s4j-accent-bg) 或 color-mix(var(--s4j-accent))'],
      [/#99f6e4/i, '#99f6e4 → 请用 var(--s4j-accent-soft)'],
      [/#fdba74/i, '#fdba74 → 请用 var(--risk-medium)'],
      [/#fca5a5/i, '#fca5a5 → 请用 var(--risk-high)'],
      [/#dbeafe/i, '#dbeafe → 请用 var(--s4j-text-soft)'],
      [/rgba\(\s*2\s*,\s*6\s*,\s*23/i, 'rgba(2,6,23,·) → 请用 var(--s4j-scrim) 或 color-mix(var(--s4j-bg))']
    ]
    for (const file of walkVue(path.join(root, 'src'))) {
      const src = readFileSync(file, 'utf8')
      const styleBlocks = (src.match(/<style[^>]*>([\s\S]*?)<\/style>/g) || []).join('\n')
      if (!styleBlocks) continue
      for (const [pattern, hint] of blacklist) {
        if (pattern.test(styleBlocks)) offenders.push(`${path.relative(root, file)}: ${hint}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('keeps Quasar and its stylesheet out of the application entry', () => {
    const main = readFileSync(path.join(root, 'src/main.js'), 'utf8')
    const vite = readFileSync(path.join(root, 'vite.config.js'), 'utf8')
    const pkg = readFileSync(path.join(root, 'package.json'), 'utf8')
    expect(main).not.toMatch(/quasar/)
    expect(vite).not.toMatch(/quasar/)
    expect(pkg).not.toMatch(/"quasar"|"@quasar\/extras"|"@quasar\/vite-plugin"/)
    expect(readFileSync(path.join(root, 'src/components/ui/S4jButton.vue'), 'utf8')).toContain('min-height:44px')
    expect(readFileSync(path.join(root, 'src/components/ui/S4jButton.vue'), 'utf8')).toContain('min-height:40px')
  })
})
