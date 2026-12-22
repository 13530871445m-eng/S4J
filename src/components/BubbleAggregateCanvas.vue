<script setup>
import { ref, onMounted, onUnmounted, watch, nextTick } from 'vue'
import S4jEmptyState from '@/components/ui/S4jEmptyState.vue'

const props = defineProps({
  bubbleData: {
    type: Array,
    default: () => []
  }
})

const emit = defineEmits(['drilldown'])

const canvasRef = ref(null)
const containerRef = ref(null)
const tooltipRef = ref(null)
const tooltipData = ref(null)
const tooltipPos = ref({ x: 0, y: 0 })
const hoveredType = ref('')

let ctx = null
let bubbles = []
let hoveredIndex = -1

const PADDING = 18

function withColorAlpha(color, alpha) {
  const value = String(color || '').trim()
  const hex6 = value.match(/^#([0-9a-fA-F]{6})$/)
  if (hex6) {
    const r = parseInt(hex6[1].slice(0, 2), 16)
    const g = parseInt(hex6[1].slice(2, 4), 16)
    const b = parseInt(hex6[1].slice(4, 6), 16)
    return `rgba(${r}, ${g}, ${b}, ${alpha})`
  }
  const hex3 = value.match(/^#([0-9a-fA-F]{3})$/)
  if (hex3) {
    const r = parseInt(hex3[1][0] + hex3[1][0], 16)
    const g = parseInt(hex3[1][1] + hex3[1][1], 16)
    const b = parseInt(hex3[1][2] + hex3[1][2], 16)
    return `rgba(${r}, ${g}, ${b}, ${alpha})`
  }
  const rgb = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i)
  if (rgb) {
    return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`
  }
  return value || `rgba(224, 102, 56, ${alpha})`
}

function getDisplayLines(text, maxChars = 6) {
  const value = String(text || '')
  if (value.length <= maxChars) return [value]
  return [
    value.slice(0, maxChars),
    value.length > maxChars * 2 ? `${value.slice(maxChars, maxChars * 2 - 1)}…` : value.slice(maxChars)
  ].filter(Boolean)
}

function getLayoutBounds(w, h) {
  // 宽屏下预留右侧快速跳转列表区域，底部预留图例高度，避免气泡与控件重叠
  const rightReserve = w > 640 ? 236 : 0
  const left = PADDING
  const right = Math.max(left + 160, w - rightReserve - PADDING)
  const top = PADDING
  const bottom = Math.max(top + 140, h - 56)
  return {
    left,
    right,
    top,
    bottom,
    cx: (left + right) / 2,
    cy: (top + bottom) / 2,
    usableW: right - left,
    usableH: bottom - top
  }
}

function initCanvas() {
  const canvas = canvasRef.value
  const container = containerRef.value
  if (!canvas || !container) return
  const dpr = window.devicePixelRatio || 1
  const rect = container.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  canvas.width = rect.width * dpr
  canvas.height = rect.height * dpr
  canvas.style.width = rect.width + 'px'
  canvas.style.height = rect.height + 'px'
  ctx = canvas.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  buildBubbles(rect.width, rect.height)
  draw()
}

function resolveHardCollisions(bounds, gap = 8) {
  let moved = false
  for (let i = 0; i < bubbles.length; i++) {
    const a = bubbles[i]
    for (let j = i + 1; j < bubbles.length; j++) {
      const b = bubbles[j]
      let dx = b.x - a.x
      let dy = b.y - a.y
      let dist = Math.hypot(dx, dy)
      const minDist = a.r + b.r + gap
      if (dist < minDist) {
        moved = true
        if (dist < 0.001) {
          const angle = ((i + j + 1) * 2.399963)
          dx = Math.cos(angle)
          dy = Math.sin(angle)
          dist = 1
        }
        const push = (minDist - dist) * 0.52
        const nx = dx / dist
        const ny = dy / dist
        // 大气泡相对更稳，小气泡更灵活避让
        const totalR = a.r + b.r || 1
        const weightA = b.r / totalR
        const weightB = a.r / totalR
        a.x -= nx * push * weightA * 2
        a.y -= ny * push * weightA * 2
        b.x += nx * push * weightB * 2
        b.y += ny * push * weightB * 2
      }
    }
  }
  for (const b of bubbles) {
    const minX = Math.min(bounds.cx, bounds.left + b.r)
    const maxX = Math.max(bounds.cx, bounds.right - b.r)
    const minY = Math.min(bounds.cy, bounds.top + b.r)
    const maxY = Math.max(bounds.cy, bounds.bottom - b.r)
    b.x = Math.max(minX, Math.min(maxX, b.x))
    b.y = Math.max(minY, Math.min(maxY, b.y))
  }
  return moved
}

function buildBubbles(w, h) {
  if (!props.bubbleData || props.bubbleData.length === 0) {
    bubbles = []
    return
  }
  const bounds = getLayoutBounds(w, h)
  const sorted = props.bubbleData
    .map((d, origIndex) => ({ ...d, origIndex }))
    .sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0))

  const sqrtValues = sorted.map((d) => Math.sqrt(Math.max(1, Number(d.count) || 1)))
  const minSqrt = Math.min(...sqrtValues)
  const maxSqrt = Math.max(...sqrtValues)
  const span = Math.max(0.001, maxSqrt - minSqrt)

  // 根据可用面积动态确定大小半径区间，既拉开 244 起与 1 起的视觉比例，又确保紧凑态零重叠
  const minDim = Math.min(bounds.usableW, bounds.usableH)
  const desiredMaxR = Math.min(78, Math.max(46, minDim * 0.25))
  const desiredMinR = Math.min(26, Math.max(20, minDim * 0.085))

  const rawRadii = sqrtValues.map((sv) => {
    const t = maxSqrt === minSqrt ? 0.5 : (sv - minSqrt) / span
    return desiredMinR + Math.pow(t, 0.85) * (desiredMaxR - desiredMinR)
  })

  // 面积守恒缩放：确保所有圆（含间距）总面积不超过可用舞台面积的 46%
  const padGap = 7
  const totalCircleArea = rawRadii.reduce((sum, r) => sum + Math.PI * (r + padGap * 0.5) * (r + padGap * 0.5), 0)
  const maxAllowedArea = bounds.usableW * bounds.usableH * 0.46
  const areaScale = totalCircleArea > maxAllowedArea ? Math.sqrt(maxAllowedArea / totalCircleArea) : 1

  // 黄金角螺旋初始排布：最大气泡居中，其余按黄金角向外展开，利于横向扁舞台排布
  const aspectX = Math.max(1, bounds.usableW / Math.max(1, bounds.usableH))
  bubbles = sorted.map((d, i) => {
    const r = Math.max(19, rawRadii[i] * areaScale)
    const angle = i * 2.399963229728653
    const dist = i === 0 ? 0 : Math.sqrt(i) * (r * 1.45 + 18)
    const x = bounds.cx + Math.cos(angle) * dist * Math.min(1.65, aspectX * 0.85)
    const y = bounds.cy + Math.sin(angle) * dist * 0.72
    return {
      x: Math.max(bounds.left + r, Math.min(bounds.right - r, x)),
      y: Math.max(bounds.top + r, Math.min(bounds.bottom - r, y)),
      r,
      targetR: r,
      vx: 0,
      vy: 0,
      ...d,
      index: i
    }
  })

  // 同步确定性圆堆积求解（<1.5ms）：温和向中心聚拢 + 硬碰撞分离，首帧即无重叠
  for (let step = 0; step < 120; step++) {
    const pull = step < 60 ? 0.032 : 0.012
    for (const b of bubbles) {
      b.x += (bounds.cx - b.x) * pull
      b.y += (bounds.cy - b.y) * pull
    }
    const hadCollision = resolveHardCollisions(bounds, padGap)
    if (!hadCollision && step > 35) break
  }
}

function draw() {
  const canvas = canvasRef.value
  if (!canvas || !ctx) return
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  ctx.clearRect(0, 0, w, h)

  // 非悬停气泡先画，悬停气泡最后画在最上层
  const ordered = hoveredIndex >= 0
    ? [...bubbles.filter((b) => b.index !== hoveredIndex), bubbles[hoveredIndex]].filter(Boolean)
    : bubbles

  for (const b of ordered) {
    const isHovered = b.index === hoveredIndex
    const r = isHovered ? b.r * 1.07 : b.r

    // 轻量外环，避免低配显卡掉帧
    ctx.beginPath()
    ctx.arc(b.x, b.y, r + (isHovered ? 6 : 2.5), 0, Math.PI * 2)
    ctx.fillStyle = withColorAlpha(b.color, isHovered ? 0.18 : 0.08)
    ctx.fill()

    // 立体微渐变球体填充
    const grad = ctx.createRadialGradient(b.x - r * 0.28, b.y - r * 0.3, r * 0.1, b.x, b.y, r)
    grad.addColorStop(0, withColorAlpha(b.color, 0.96))
    grad.addColorStop(1, withColorAlpha(b.color, 0.78))
    ctx.beginPath()
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2)
    ctx.fillStyle = grad
    ctx.fill()

    // 边框
    ctx.beginPath()
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2)
    ctx.strokeStyle = isHovered ? '#ffffff' : b.color
    ctx.lineWidth = isHovered ? 2 : 1.5
    ctx.stroke()

    // 标签：事故类型（小半径气泡固定单行截断，大半径允许两行，避免与下方起数重叠）
    ctx.fillStyle = '#ffffff'
    const labelSize = Math.max(13, Math.min(15, r / 3.4))
    ctx.font = `600 ${labelSize}px "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const rawType = String(b.type || '')
    const lines = r >= 42
      ? getDisplayLines(rawType, r >= 52 ? 6 : 4)
      : [rawType.length > (r >= 30 ? 4 : 3) ? `${rawType.slice(0, r >= 30 ? 3 : 2)}…` : rawType]
    const lineHeight = labelSize + 2
    if (lines.length > 1) {
      ctx.fillText(lines[0], b.x, b.y - lineHeight, r * 1.56)
      ctx.fillText(lines[1], b.x, b.y, r * 1.66)
    } else {
      ctx.fillText(lines[0], b.x, b.y - Math.max(7, labelSize * 0.56), r * 1.62)
    }

    // 标签：事故起数（等宽数字）
    ctx.fillStyle = 'rgba(255,255,255,0.92)'
    const countSize = Math.max(13, Math.min(14, r / 3.8))
    ctx.font = `600 ${countSize}px "JetBrains Mono", "Microsoft YaHei", monospace`
    const countY = lines.length > 1 ? b.y + lineHeight + 1 : b.y + Math.max(8, countSize * 0.62)
    ctx.fillText(`${b.count} 起`, b.x, countY, r * 1.5)
  }
}

function getMousePos(evt) {
  const canvas = canvasRef.value
  const rect = canvas.getBoundingClientRect()
  return {
    x: evt.clientX - rect.left,
    y: evt.clientY - rect.top
  }
}

function onMouseMove(evt) {
  const pos = getMousePos(evt)
  let found = -1
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i]
    const dx = pos.x - b.x
    const dy = pos.y - b.y
    if (dx * dx + dy * dy <= b.r * b.r) {
      found = i
      break
    }
  }
  if (found !== hoveredIndex) {
    hoveredIndex = found
    hoveredType.value = found >= 0 ? bubbles[found].type : ''
    if (found >= 0) {
      tooltipData.value = bubbles[found]
      // v1.2（U5）：改用视口坐标 + Teleport + position:fixed，避免父容器 overflow:hidden 裁剪 tooltip
      tooltipPos.value = clampTooltipPos(evt.clientX + 16, evt.clientY + 16)
    } else {
      tooltipData.value = null
    }
    draw()
  } else if (found >= 0) {
    tooltipPos.value = clampTooltipPos(evt.clientX + 16, evt.clientY + 16)
  }
}

function focusBubbleByType(type) {
  const idx = bubbles.findIndex((item) => item.type === type)
  hoveredIndex = idx
  hoveredType.value = idx >= 0 ? type : ''
  draw()
}

function clearBubbleFocus() {
  if (hoveredIndex < 0) return
  hoveredIndex = -1
  hoveredType.value = ''
  draw()
}

// v1.2（U5）：tooltip 边界保护，避免溢出视口右下边缘
function clampTooltipPos(x, y) {
  const TT_W = 300
  const TT_H = 200
  const MARGIN = 8
  const maxX = window.innerWidth - TT_W - MARGIN
  const maxY = window.innerHeight - TT_H - MARGIN
  return {
    x: Math.max(MARGIN, Math.min(x, maxX)),
    y: Math.max(MARGIN, Math.min(y, maxY))
  }
}

function onMouseLeave() {
  hoveredIndex = -1
  hoveredType.value = ''
  tooltipData.value = null
  draw()
}

function onClick(evt) {
  const pos = getMousePos(evt)
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i]
    const dx = pos.x - b.x
    const dy = pos.y - b.y
    if (dx * dx + dy * dy <= b.r * b.r) {
      emit('drilldown', b.type)
      return
    }
  }
}

let resizeObserver = null

onMounted(() => {
  nextTick(() => {
    initCanvas()
    const canvas = canvasRef.value
    if (canvas) {
      canvas.addEventListener('mousemove', onMouseMove)
      canvas.addEventListener('mouseleave', onMouseLeave)
      canvas.addEventListener('click', onClick)
    }
    resizeObserver = new ResizeObserver(() => {
      initCanvas()
    })
    if (containerRef.value) resizeObserver.observe(containerRef.value)
  })
})

onUnmounted(() => {
  const canvas = canvasRef.value
  if (canvas) {
    canvas.removeEventListener('mousemove', onMouseMove)
    canvas.removeEventListener('mouseleave', onMouseLeave)
    canvas.removeEventListener('click', onClick)
  }
  if (resizeObserver) resizeObserver.disconnect()
})

watch(() => props.bubbleData, () => {
  nextTick(() => {
    initCanvas()
  })
}, { deep: true })
</script>

<template>
  <div ref="containerRef" class="bubble-container">
    <S4jEmptyState
      v-if="!bubbleData.length"
      class="bubble-empty"
      title="暂无事故类型数据"
      description="调整顶部筛选条件或刷新历史库后重试。"
    />
    <canvas ref="canvasRef" class="bubble-canvas" aria-hidden="true" />
    <nav class="bubble-access-list" aria-label="事故类型列表">
      <button
        v-for="item in bubbleData"
        :key="item.type"
        type="button"
        :class="{ 'is-highlighted': hoveredType === item.type }"
        @mouseenter="focusBubbleByType(item.type)"
        @mouseleave="clearBubbleFocus"
        @focus="focusBubbleByType(item.type)"
        @blur="clearBubbleFocus"
        @click="emit('drilldown', item.type)"
      >
        <span class="bubble-access-list__label">
          <i class="bubble-access-list__dot" :style="{ backgroundColor: item.color }" aria-hidden="true" />
          <span>{{ item.type }}</span>
        </span>
        <strong>{{ item.count }} 起</strong>
      </button>
    </nav>
    <Teleport to="body">
      <div
        v-if="tooltipData"
        ref="tooltipRef"
        class="bubble-tooltip"
        :style="{ left: tooltipPos.x + 'px', top: tooltipPos.y + 'px' }"
      >
        <div class="tt-title">{{ tooltipData.type }}（{{ tooltipData.count }} 起）</div>
        <div class="tt-sep" />
        <div class="tt-sub">前 3 位高风险事故</div>
        <div
          v-for="(t, idx) in tooltipData.top3"
          :key="idx"
          class="tt-item"
        >
          <span class="tt-rank">{{ idx + 1 }}</span>
          <span class="tt-name" :title="t.name">{{ t.name }}</span>
          <span class="tt-score">{{ t.score }}</span>
        </div>
        <div class="tt-footer">点击查看全部 {{ tooltipData.count }} 起</div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.bubble-empty { position: absolute; inset: 0; z-index: 2; display: grid; place-items: center; background: color-mix(in srgb, var(--s4j-bg) 82%, transparent); }
.bubble-container {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: radial-gradient(circle at 38% 48%, var(--s4j-surface-overlay), transparent 64%);
}
.bubble-canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: pointer;
}
.bubble-access-list {
  position: absolute;
  top: 14px;
  right: 14px;
  z-index: 5;
  width: 214px;
  max-height: calc(100% - 28px);
  display: grid;
  gap: 5px;
  overflow: auto;
  padding: 10px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-card);
  background: color-mix(in srgb, var(--s4j-surface-muted) 92%, transparent);
  backdrop-filter: blur(12px);
  box-shadow: var(--s4j-shadow-card);
}
.bubble-access-list button {
  min-height: 36px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border: 1px solid transparent;
  border-radius: var(--s4j-radius-control);
  padding: 0 9px;
  color: var(--s4j-text-primary);
  background: var(--s4j-surface-card);
  cursor: pointer;
  font-size: var(--s4j-text-sm);
  text-align: left;
  transition: border-color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.bubble-access-list button:hover,
.bubble-access-list button:focus-visible,
.bubble-access-list button.is-highlighted {
  border-color: var(--s4j-accent-border);
  background: var(--s4j-accent-bg);
  outline: none;
}
.bubble-access-list button:focus-visible { box-shadow: var(--s4j-focus-ring); }
.bubble-access-list__label {
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 7px;
}
.bubble-access-list__dot {
  flex: 0 0 8px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.bubble-access-list__label span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bubble-access-list button strong {
  flex: 0 0 auto;
  color: var(--s4j-accent);
  font-family: var(--s4j-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: var(--s4j-text-xs);
}
.bubble-tooltip {
  position: fixed;
  z-index: var(--z-index-content-overlay);
  min-width: 224px;
  max-width: 300px;
  padding: 11px 13px;
  border-radius: var(--s4j-radius-card);
  background: var(--s4j-surface-elevated);
  border: 1px solid var(--s4j-border-strong);
  color: var(--s4j-text-primary);
  box-shadow: var(--s4j-shadow-panel);
  pointer-events: none;
  font-size: var(--s4j-text-base);
}
.tt-title { font-weight: 700; font-size: var(--s4j-text-base); }
.tt-sep { height: 1px; background: var(--s4j-border); margin: 8px 0; }
.tt-sub { color: var(--s4j-text-secondary); margin-bottom: 6px; font-size: var(--s4j-text-sm); }
.tt-item { display: flex; align-items: center; gap: 8px; margin-bottom: 5px; }
.tt-rank {
  width: 17px;
  height: 17px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--s4j-surface-overlay-strong);
  font-family: var(--s4j-font-mono);
  font-size: var(--s4j-text-xs);
  font-weight: 700;
  flex-shrink: 0;
}
.tt-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tt-score { color: var(--risk-extreme); font-family: var(--s4j-font-mono); font-weight: 700; flex-shrink: 0; }
.tt-footer {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--s4j-border);
  color: var(--s4j-text-muted);
  font-size: var(--s4j-text-sm);
  text-align: center;
}
@media (max-width: 640px) {
  .bubble-access-list { width: 172px; }
}
</style>
