// S4J 主题 composable（阶段 0 新增 · src/composables/ 目录首个成员）
// 职责：<html data-theme> 读写、localStorage 持久化、系统偏好首次探测、主题变更事件派发
// 约束：唯一主题真源。任何组件不得自行读写 data-theme / localStorage('s4j-theme')

import { readonly, ref } from 'vue'

export const THEME_STORAGE_KEY = 's4j-theme'
export const THEME_CHANGE_EVENT = 's4j:theme-change'
export const THEMES = ['dark', 'light']

const theme = ref('dark')
let initialized = false

function isBrowser() {
  return typeof window !== 'undefined' && typeof document !== 'undefined'
}

/** 探测应使用的主题：存储值 > index.html 内联脚本已设定值 > 系统偏好 > 暗色默认 */
function detectTheme() {
  if (!isBrowser()) return 'dark'
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (THEMES.includes(stored)) return stored
  } catch {
    /* localStorage 不可用时静默降级 */
  }
  const preApplied = document.documentElement.dataset.theme
  if (THEMES.includes(preApplied)) return preApplied
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) return 'light'
  return 'dark'
}

function applyTheme(next, { persist = true } = {}) {
  if (!THEMES.includes(next)) return
  if (isBrowser()) document.documentElement.dataset.theme = next
  theme.value = next
  if (!isBrowser()) return
  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      /* 持久化失败不阻塞切换 */
    }
  }
  // 供画布/图表组件监听后重绘（见 useThemeColors.js，阶段 3 引入）
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { theme: next } }))
}

function init() {
  if (initialized) return
  initialized = true
  const detected = detectTheme()
  // 首次初始化不派发事件：index.html 内联脚本已先于渲染定好 data-theme
  applyTheme(detected, { persist: false })
}

/**
 * useTheme()
 * @returns {{ theme: Readonly<import('vue').Ref<'dark'|'light'>>, toggleTheme: () => void, setTheme: (t: 'dark'|'light') => void }}
 */
export function useTheme() {
  init()
  return {
    theme: readonly(theme),
    toggleTheme() {
      applyTheme(theme.value === 'dark' ? 'light' : 'dark')
    },
    setTheme(next) {
      applyTheme(next)
    },
  }
}

/** 供测试重置内部状态（不在生产代码中使用） */
export function __resetThemeForTest() {
  initialized = false
  theme.value = 'dark'
}
