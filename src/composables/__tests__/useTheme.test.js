// @vitest-environment happy-dom
import { watch } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'
import { THEME_STORAGE_KEY, __resetThemeForTest, useTheme } from '../useTheme.js'

describe('useTheme', () => {
  afterEach(() => {
    window.localStorage.removeItem(THEME_STORAGE_KEY)
    document.documentElement.dataset.theme = 'dark'
    __resetThemeForTest()
  })

  it('writes data-theme before theme subscribers read canvas colors', () => {
    window.localStorage.removeItem(THEME_STORAGE_KEY)
    document.documentElement.dataset.theme = 'dark'
    __resetThemeForTest()
    const { theme, setTheme } = useTheme()
    let attributeAtNotify = ''
    const stop = watch(theme, () => {
      attributeAtNotify = document.documentElement.dataset.theme || ''
    }, { flush: 'sync' })
    setTheme('light')
    expect(theme.value).toBe('light')
    expect(attributeAtNotify).toBe('light')
    stop()
  })
})
