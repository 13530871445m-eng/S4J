#!/usr/bin/env node
/**
 * S4J 遗留裸色值 → design tokens 批量替换脚本（阶段 3/4 共用）
 * 用法：node scripts/tokenize-legacy-colors.mjs [--dry] <file...>
 * 规则：只处理 <style> 块内的字面量；映射表见 LEGACY_MAP / alpha 系函数。
 * 与项目实践一致：先 --dry 预览，再实际执行；豁免名单在脚本白名单登记。
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

const dry = process.argv.includes('--dry')

/** 展开通配符参数（如 src/components/agent/*.vue），兼容非 bash 环境 */
function expandGlob(pattern) {
  const starIndex = pattern.indexOf('*')
  if (starIndex === -1) return [pattern]
  const directory = pattern.slice(0, Math.max(pattern.lastIndexOf('/', starIndex), 0)) || '.'
  const suffix = pattern.slice(pattern.lastIndexOf('/') + 1)
  const extension = suffix.startsWith('*.') ? suffix.slice(1) : null
  try {
    return readdirSync(directory)
      .filter((name) => (extension ? name.endsWith(extension) : true))
      .map((name) => path.join(directory, name).replace(/\\/g, '/'))
      .filter((file) => statSync(file).isFile())
  } catch {
    return []
  }
}

const files = process.argv.slice(2).filter((arg) => !arg.startsWith('--')).flatMap(expandGlob)
if (!files.length) {
  console.error('用法: node scripts/tokenize-legacy-colors.mjs [--dry] <file...>')
  process.exit(1)
}

function percent(alpha) {
  return Math.round(alpha * 100)
}

/** 实色 hex 直接映射 */
const HEX_MAP = {
  '#14b8a6': 'var(--s4j-accent)',
  '#2dd4bf': 'var(--s4j-accent-hover)',
  '#5eead4': 'var(--s4j-accent-soft)',
  '#99f6e4': 'var(--s4j-accent-soft)',
  '#ccfbf1': 'var(--s4j-accent-soft)',
  '#0f766e': 'var(--s4j-accent)',
  '#0d9488': 'var(--s4j-accent)',
  '#031716': 'var(--s4j-accent-contrast)',
  '#f8fafc': 'var(--s4j-text-primary)',
  '#f1f5f9': 'var(--s4j-text-primary)',
  '#e2e8f0': 'var(--s4j-text-primary)',
  '#d5deeb': 'var(--s4j-text-primary)',
  '#cbd5e1': 'var(--s4j-text-soft)',
  '#dbeafe': 'var(--s4j-text-soft)',
  '#bfdbfe': 'var(--s4j-text-soft)',
  '#93c5fd': 'var(--s4j-text-soft)',
  '#e0f2fe': 'var(--s4j-text-soft)',
  '#c0ccdc': 'var(--s4j-text-secondary)',
  '#94a3b8': 'var(--s4j-text-secondary)',
  '#7d8ca3': 'var(--s4j-text-muted)',
  '#64748b': 'var(--s4j-text-muted)',
  '#101a2b': 'var(--s4j-surface)',
  '#0f172a': 'var(--s4j-surface)',
  '#162033': 'var(--s4j-surface-elevated)',
  '#0b1320': 'var(--s4j-surface-muted)',
  '#111c2c': 'var(--s4j-surface-muted)',
  '#1e293b': 'var(--s4j-surface-overlay-strong)',
  '#07131f': 'var(--s4j-bg)',
  '#07111d': 'var(--s4j-bg)',
  '#070c16': 'var(--s4j-bg)',
  '#334155': 'var(--s4j-border-strong)',
  '#fdba74': 'var(--risk-medium)',
  '#fed7aa': 'var(--risk-medium)',
  '#fde68a': 'var(--risk-medium)',
  '#fef08a': 'var(--risk-medium)',
  '#fca5a5': 'var(--risk-high)',
  '#fecaca': 'var(--risk-high)',
  '#fee2e2': 'var(--risk-high)',
  '#bbf7d0': 'var(--risk-low)',
  '#a7f3d0': 'var(--risk-low)',
  '#86efac': 'var(--risk-low)',
  '#fef3c7': 'var(--risk-medium)',
  '#f59e0b': 'var(--risk-medium)',
  '#fbbf24': 'var(--risk-medium)',
  '#e6fffb': 'var(--s4j-accent-soft)',
  '#e5edf7': 'var(--s4j-text-primary)',
  '#dbe5f2': 'var(--s4j-text-primary)',
  '#b6c4d5': 'var(--s4j-text-secondary)',
  '#b6e8e3': 'var(--s4j-accent-soft)',
  '#091320': 'var(--s4j-bg)',
  '#042f2e': 'var(--s4j-surface-muted)',
  '#1d4ed8': 'var(--s4j-accent)',
  '#38bdf8': 'var(--s4j-info)',
  '#7dd3fc': 'var(--s4j-info)',
  '#bae6fd': 'var(--s4j-info)',
  '#c4b5fd': 'var(--s4j-accent-soft)',
  '#26415f': 'var(--s4j-surface-elevated)',
  '#243b53': 'var(--s4j-surface-elevated)',
  '#1f3b57': 'var(--s4j-surface-muted)',
  '#0f1928': 'var(--s4j-surface)',
  '#172554': 'var(--s4j-bg)',
  '#052e2b': 'var(--s4j-surface-muted)',
  '#edf2f7': 'var(--s4j-text-primary)',
  '#d8e1ea': 'var(--s4j-text-soft)',
  '#d8e2ee': 'var(--s4j-text-soft)',
  '#7f1d1d': 'var(--s4j-danger)',
  '#f87171': 'var(--risk-high)',
  '#475569': 'var(--s4j-text-muted)',
  '#92400e': 'var(--risk-medium)',
  '#fffbeb': 'var(--risk-medium)',
  '#e0e7ff': 'var(--s4j-text-soft)',
  '#3730a3': 'var(--s4j-accent)',
  '#e5edf5': 'var(--s4j-text-soft)',
  '#fbfcfe': 'var(--s4j-text-primary)',
  '#f0f5fa': 'var(--s4j-text-soft)',
  '#bfcee0': 'var(--s4j-text-secondary)',
  '#273449': 'var(--s4j-surface-elevated)',
  '#0c4a6e': 'var(--s4j-info)',
  '#166534': 'var(--risk-low)',
  '#dcfce7': 'var(--risk-low)',
  '#991b1b': 'var(--risk-extreme)',
  '#b45309': 'var(--risk-medium)',
  '#451a03': 'var(--risk-medium)',
  '#1c1917': 'var(--s4j-bg)',
  '#355070': 'var(--s4j-text-secondary)',
  '#f8fbff': 'var(--s4j-text-primary)',
  '#f4f9ff': 'var(--s4j-text-primary)',
  '#eef6ff': 'var(--s4j-text-primary)',
  '#2563eb': 'var(--s4j-accent)',
  '#ef4444': 'var(--risk-extreme)',
  '#f97316': 'var(--risk-high)',
  '#eab308': 'var(--risk-medium)',
  '#3b82f6': 'var(--s4j-info)'
}

/** rgba() 系映射：按旧基色归类到语义令牌 */
function mapRgba(r, g, b, alpha) {
  const a = percent(alpha)
  const mix = (token, p = a) => `color-mix(in srgb, ${token} ${p}%, transparent)`
  if (r === 20 && g === 184 && b === 166) return alpha < 0.15 ? 'var(--s4j-accent-bg)' : mix('var(--s4j-accent)')
  if (r === 45 && g === 212 && b === 191) return mix('var(--s4j-accent)')
  if (r === 148 && g === 163 && b === 184) {
    if (alpha <= 0.1) return 'var(--s4j-surface-overlay)'
    if (alpha <= 0.2) return 'var(--s4j-border)'
    return 'var(--s4j-border-hover)'
  }
  if (r === 59 && g === 130 && b === 246) return mix('var(--s4j-info)')
  if (r === 96 && g === 165 && b === 250) return mix('var(--s4j-info)')
  if (r === 56 && g === 189 && b === 248) return mix('var(--s4j-info)')
  if (r === 125 && g === 211 && b === 252) return mix('var(--s4j-info)')
  if (r === 14 && g === 116 && b === 144) return mix('var(--s4j-info)')
  if (r === 37 && g === 99 && b === 235) return mix('var(--s4j-accent)')
  if (r === 245 && g === 158 && b === 11) return mix('var(--risk-medium)')
  if (r === 217 && g === 119 && b === 6) return mix('var(--risk-medium)')
  if (r === 251 && g === 191 && b === 36) return mix('var(--risk-medium)')
  if (r === 120 && g === 53 && b === 15) return mix('var(--risk-medium)', Math.max(10, Math.round(a * 0.6)))
  if (r === 248 && g === 113 && b === 113) return mix('var(--risk-extreme)')
  if (r === 5 && g === 150 && b === 105) return mix('var(--risk-low)')
  if (r === 185 && g === 28 && b === 28) return mix('var(--risk-extreme)')
  if (r === 191 && g === 205 && b === 219) return mix('var(--s4j-text-soft)')
  if (r === 71 && g === 85 && b === 105) return mix('var(--s4j-text-muted)', Math.max(16, a))
  if (r === 249 && g === 115 && b === 22) return mix('var(--risk-high)')
  if (r === 239 && g === 68 && b === 68) return mix('var(--risk-extreme)')
  if (r === 234 && g === 179 && b === 8) return mix('var(--risk-medium)')
  if (r === 34 && g === 197 && b === 94) return mix('var(--risk-low)')
  if (r === 127 && g === 29 && b === 29) return mix('var(--s4j-danger)', Math.max(16, Math.round(a * 0.7)))
  if (r === 2 && g === 6 && b === 23) return alpha >= 0.5 ? 'var(--s4j-scrim)' : mix('var(--s4j-bg)')
  if (r === 15 && g === 23 && b === 42) return mix('var(--s4j-surface)')
  if (r === 7 && g === 12 && b === 22) return mix('var(--s4j-bg)')
  if (r === 11 && g === 18 && b === 32) return mix('var(--s4j-surface-muted)')
  if (r === 255 && g === 255 && b === 255) {
    if (alpha <= 0.08) return 'var(--s4j-surface-overlay)'
    if (alpha <= 0.16) return 'var(--s4j-highlight-line)'
    return 'var(--s4j-border-hover)'
  }
  if (r === 120 && g === 190 && b === 255) return mix('var(--s4j-accent)')
  return null
}

function tokenizeStyleBlock(block) {
  let next = block.replace(/rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)/gi, (raw, r, g, b, a) => {
    const mapped = mapRgba(Number(r), Number(g), Number(b), Number(a))
    return mapped || raw
  })
  for (const [hex, token] of Object.entries(HEX_MAP)) {
    next = next.replace(new RegExp(hex.replace('#', '#'), 'gi'), token)
  }
  return next
}

for (const file of files) {
  const source = readFileSync(file, 'utf8')
  let changed = 0
  const output = source.replace(/<style[^>]*>([\s\S]*?)<\/style>/g, (raw, block) => {
    const tokenized = tokenizeStyleBlock(block)
    if (tokenized !== block) changed += 1
    return raw.replace(block, tokenized)
  })
  if (output === source) {
    console.log(`[skip] ${file}（无需替换）`)
    continue
  }
  if (dry) {
    console.log(`[dry] ${file}（${changed} 个 style 块将被改写）`)
  } else {
    writeFileSync(file, output, 'utf8')
    console.log(`[done] ${file}（${changed} 个 style 块已改写）`)
  }
}
