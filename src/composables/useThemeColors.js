// S4J 画布/图表主题工具（阶段 3 §6）
// 职责：把 CSS 令牌解析为 plain object 供 ECharts / 自绘 Canvas 消费；
//       监听 useTheme 派发的主题变更事件，返回解绑函数。
// 口径：只换配色传参，不动渲染/布局逻辑。

import { THEME_CHANGE_EVENT } from '@/composables/useTheme'

function readToken(name, fallback = '') {
  if (typeof window === 'undefined' || typeof document === 'undefined') return fallback
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

/**
 * 解析当前主题下的画布配色。
 * @returns {{ bg:string, surface:string, border:string, textPrimary:string, textSecondary:string,
 *   accent:string, accentHover:string, riskLow:string, riskMedium:string, riskHigh:string, riskExtreme:string,
 *   nodeBg:string, nodeBorder:string, edge:string, label:string }}
 */
export function resolveThemeColors() {
  return {
    bg: readToken('--s4j-bg', '#1c1b1a'),
    surface: readToken('--s4j-surface', '#2a2927'),
    border: readToken('--s4j-border', 'rgba(245,244,241,0.10)'),
    textPrimary: readToken('--s4j-text-primary', '#f5f4f1'),
    textSecondary: readToken('--s4j-text-secondary', '#b8b5af'),
    accent: readToken('--s4j-accent', '#e06638'),
    accentHover: readToken('--s4j-accent-hover', '#eb7a4e'),
    riskLow: readToken('--risk-low', '#639922'),
    riskMedium: readToken('--risk-medium', '#ef9f27'),
    riskHigh: readToken('--risk-high', '#d85a30'),
    riskExtreme: readToken('--risk-extreme', '#a32d2d'),
    nodeBg: readToken('--s4j-surface-elevated', '#353331'),
    nodeBorder: readToken('--s4j-border-hover', 'rgba(245,244,241,0.20)'),
    edge: readToken('--s4j-text-muted', '#8a8781'),
    label: readToken('--s4j-instrument-label', '#b8b5af'),
    nodeConsequence: readToken('--s4j-node-consequence', '#7c3aed'),
    nodeConsequenceBorder: readToken('--s4j-node-consequence-border', '#c4b5fd')
  }
}

/**
 * 监听主题变更（useTheme 切换后派发）。
 * @param {(theme: 'dark'|'light') => void} callback
 * @returns {() => void} 解绑函数
 */
export function onThemeChange(callback) {
  if (typeof window === 'undefined') return () => {}
  const handler = (event) => callback(event?.detail?.theme || document.documentElement.dataset.theme || 'dark')
  window.addEventListener(THEME_CHANGE_EVENT, handler)
  return () => window.removeEventListener(THEME_CHANGE_EVENT, handler)
}
