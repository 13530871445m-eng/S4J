#!/usr/bin/env node
/**
 * S4J 硬编码颜色审计（阶段 4 §7.1）
 * 用法：node scripts/audit-hardcoded-colors.mjs
 * 规则：扫描 src 下活跃 .vue 组件 <style> 块中的裸色值（#hex / rgb(a) / hsl）。
 * 豁免名单（零引用死代码与登记过的主题专属修正）见 EXEMPT_* 常量；其余一律视为违规。
 * 退出码：0 = 仅豁免项，1 = 存在违规（可接入 CI）。
 */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

/** 零引用死代码豁免（与 s4jUiFoundation.test.js 的 LEGACY_DEAD 名单保持一致 + 补充确认的零引用组件） */
const EXEMPT_DEAD_FILES = new Set([
  'RealTimeRiskPanel.vue', 'SensorConfigPanel.vue', 'SensorStatusCard.vue', 'AnalysisResultPanel.vue',
  'search.vue', 'Item_tab_main.vue', 'rankPanel.vue', 'CouplingHeatmap.vue', 'TeachingTooltip.vue',
  'SystemOverviewCard.vue', 'RiskDistributionChart.vue', 'AccidentPreviewCard.vue',
  'AlgorithmSwitchPanel.vue', 'RiskNoticeCard.vue', 'RiskPointEditor.vue',
  'treeChart.vue'
].map((n) => n.toLowerCase()))

/** 逐字面量豁免登记：文件 → { 字面量集合, 理由 } */
const EXEMPT_LITERALS = {
  // 亮色浅底 WCAG AA 对比度补偿（暗色走 --risk-* 令牌，亮色需更深的主题专属修正值）
  'AccidentListPanel.vue': {
    literals: ['#8f2424', '#a13c1a', '#9c6410', '#3f6614'],
    reason: '亮色主题 AA 对比度补偿（仅 [data-theme=light] 作用域）'
  },
  // 因果图"后果"节点语义紫（画布数据色，不属品牌/风险色域）
  'SelectedAccidentCausalGraph.vue': {
    literals: ['#7c3aed'],
    reason: '后果节点语义紫（画布节点配色）'
  }
}

const COLOR_PATTERN = /(#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\))/g

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '__tests__') continue
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(p, out)
    else if (entry.name.endsWith('.vue')) out.push(p)
  }
  return out
}

const violations = []
const exempted = []

for (const file of walk(path.join(process.cwd(), 'src'))) {
  const base = path.basename(file).toLowerCase()
  if (EXEMPT_DEAD_FILES.has(base)) continue
  const src = readFileSync(file, 'utf8')
  const blocks = (src.match(/<style[^>]*>([\s\S]*?)<\/style>/g) || []).join('\n')
  if (!blocks) continue
  const allow = EXEMPT_LITERALS[path.basename(file)]
  for (const match of blocks.matchAll(COLOR_PATTERN)) {
    const literal = match[1].toLowerCase().replace(/\s+/g, '')
    if (allow && allow.literals.includes(literal)) {
      exempted.push({ file, literal, reason: allow.reason })
      continue
    }
    violations.push({ file: path.relative(process.cwd(), file).replace(/\\/g, '/'), literal: match[1] })
  }
}

console.log(`豁免登记：${exempted.length} 处（死代码文件整体跳过 + 逐字面量 ${exempted.length} 处）`)
for (const item of exempted) console.log(`  [豁免] ${item.file}: ${item.literal} — ${item.reason}`)

if (violations.length) {
  console.error(`\n违规：${violations.length} 处裸色值，请替换为令牌（可用 scripts/tokenize-legacy-colors.mjs 批量处理）：`)
  for (const item of violations) console.error(`  ${item.file}: ${item.literal}`)
  process.exit(1)
}
console.log('审计通过：活跃组件 style 块零违规。')
