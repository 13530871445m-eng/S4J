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

let ctx = null
let animationId = null
let bubbles = []
let hoveredIndex = -1
let isAnimating = false
let stableFrameCount = 0

const PADDING = 48
const SCALE_FACTOR = 3.1
const GLOW_BLUR = 18
const STABLE_VELOCITY_THRESHOLD = 0.045
const STABLE_FRAME_LIMIT = 24

function getDisplayLines(text, maxChars = 6) {
  const value = String(text || '')
  if (value.length <= maxChars) return [value]
  return [
    value.slice(0, maxChars),
    value.length > maxChars * 2 ? `${value.slice(maxChars, maxChars * 2 - 1)}…` : value.slice(maxChars)
  ].filter(Boolean)
}

function initCanvas() {
  const canvas = canvasRef.value
  const container = containerRef.value
  if (!canvas || !container) return
  const dpr = window.devicePixelRatio || 1
  const rect = container.getBoundingClientRect()
  canvas.width = rect.width * dpr
  canvas.height = rect.height * dpr
  canvas.style.width = rect.width + 'px'
  canvas.style.height = rect.height + 'px'
  ctx = canvas.getContext('2d')
  ctx.scale(dpr, dpr)
  buildBubbles(rect.width, rect.height)
}

function buildBubbles(w, h) {
  if (!props.bubbleData || props.bubbleData.length === 0) {
    bubbles = []
    return
  }
  const cx = w / 2
  const cy = h / 2
  bubbles = props.bubbleData.map((d, i) => {
    const r = Math.max(38, Math.sqrt(d.count) * SCALE_FACTOR)
    // deterministic seed based on index for stable positions
    const angle = (i / props.bubbleData.length) * Math.PI * 2 + (i * 1.3)
    const dist = Math.min(w, h) * 0.24 + (i % 3) * 46
    return {
      x: cx + Math.cos(angle) * dist,
      y: cy + Math.sin(angle) * dist,
      r,
      targetR: r,
      vx: 0,
      vy: 0,
      ...d,
      index: i
    }
  })
}

function simulate() {
  const canvas = canvasRef.value
  if (!canvas || bubbles.length === 0) return true
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  const cx = w / 2
  const cy = h / 2
  let isStable = true

  // gentle forces
  for (let i = 0; i < bubbles.length; i++) {
    const b = bubbles[i]
    // center attraction
    b.vx += (cx - b.x) * 0.0006
    b.vy += (cy - b.y) * 0.0006

    // repulsion
    for (let j = 0; j < bubbles.length; j++) {
      if (i === j) continue
      const o = bubbles[j]
      const dx = b.x - o.x
      const dy = b.y - o.y
      const dist = Math.sqrt(dx * dx + dy * dy) || 1
      const minDist = b.r + o.r + 24
      if (dist < minDist) {
        const force = (minDist - dist) / minDist * 0.35
        b.vx += (dx / dist) * force
        b.vy += (dy / dist) * force
      }
    }

    // damping
    b.vx *= 0.88
    b.vy *= 0.88
    b.x += b.vx
    b.y += b.vy
    if (Math.abs(b.vx) > STABLE_VELOCITY_THRESHOLD || Math.abs(b.vy) > STABLE_VELOCITY_THRESHOLD) {
      isStable = false
    }

    // boundary clamp
    b.x = Math.max(b.r + PADDING, Math.min(w - b.r - PADDING, b.x))
    b.y = Math.max(b.r + PADDING, Math.min(h - b.r - PADDING, b.y))
  }

  return isStable
}

function draw() {
  const canvas = canvasRef.value
  if (!canvas || !ctx) return
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  ctx.clearRect(0, 0, w, h)

  for (const b of bubbles) {
    const isHovered = b.index === hoveredIndex
    const r = isHovered ? b.r * 1.06 : b.r

    // glow
    ctx.save()
    ctx.shadowBlur = GLOW_BLUR
    ctx.shadowColor = b.color + '66'
    ctx.beginPath()
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2)
    ctx.fillStyle = b.color + '22'
    ctx.fill()
    ctx.restore()

    // solid fill
    ctx.beginPath()
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2)
    ctx.fillStyle = b.color + 'cc'
    ctx.fill()

    // border
    ctx.beginPath()
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2)
    ctx.strokeStyle = b.color
    ctx.lineWidth = 1.5
    ctx.stroke()

    // label: type name
    ctx.fillStyle = '#ffffff'
    const labelSize = Math.max(13, Math.min(15, r / 3.8))
    ctx.font = `600 ${labelSize}px "Segoe UI", "Microsoft YaHei", sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const lines = getDisplayLines(b.type, r >= 42 ? 6 : 4)
    const lineHeight = labelSize + 2
    const startY = b.y - (lines.length > 1 ? lineHeight / 2 : 5)
    lines.forEach((line, index) => {
      ctx.fillText(line, b.x, startY + index * lineHeight, r * 1.65)
    })

    // label: count
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.font = `500 ${Math.max(13, Math.min(14, r / 4))}px "Segoe UI", "Microsoft YaHei", sans-serif`
    ctx.fillText(`${b.count} 起`, b.x, b.y + (lines.length > 1 ? lineHeight + 10 : 13), r * 1.5)
  }
}

function loop() {
  const isStable = simulate()
  draw()

  stableFrameCount = isStable ? stableFrameCount + 1 : 0
  if (hoveredIndex < 0 && stableFrameCount >= STABLE_FRAME_LIMIT) {
    stopLoop()
    return
  }

  animationId = requestAnimationFrame(loop)
}

function startLoop() {
  if (isAnimating) return
  isAnimating = true
  stableFrameCount = 0
  animationId = requestAnimationFrame(loop)
}

function stopLoop() {
  if (animationId) cancelAnimationFrame(animationId)
  animationId = null
  isAnimating = false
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
  if (!isAnimating) startLoop()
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
    if (found >= 0) {
      tooltipData.value = bubbles[found]
      // v1.2（U5）：改用视口坐标 + Teleport + position:fixed，避免父容器 overflow:hidden 裁剪 tooltip
      tooltipPos.value = clampTooltipPos(evt.clientX + 16, evt.clientY + 16)
    } else {
      tooltipData.value = null
    }
  } else if (found >= 0) {
    tooltipPos.value = clampTooltipPos(evt.clientX + 16, evt.clientY + 16)
  }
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
  tooltipData.value = null
  stableFrameCount = 0
  startLoop()
}

function onClick(evt) {
  if (!isAnimating) startLoop()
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
    startLoop()
    const canvas = canvasRef.value
    if (canvas) {
      canvas.addEventListener('mousemove', onMouseMove)
      canvas.addEventListener('mouseleave', onMouseLeave)
      canvas.addEventListener('click', onClick)
    }
    resizeObserver = new ResizeObserver(() => {
      initCanvas()
      startLoop()
    })
    if (containerRef.value) resizeObserver.observe(containerRef.value)
  })
})

onUnmounted(() => {
  stopLoop()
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
    startLoop()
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
        @click="emit('drilldown', item.type)"
      >
        <span>{{ item.type }}</span><strong>{{ item.count }} 起</strong>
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
}
.bubble-canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: pointer;
}
.bubble-access-list {
  position: absolute;
  top: 16px;
  right: 16px;
  z-index: 5;
  width: 210px;
  max-height: calc(100% - 86px);
  display: grid;
  gap: 6px;
  overflow: auto;
  padding: 10px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-panel);
  background: color-mix(in srgb, var(--s4j-surface-muted) 88%, transparent);
  backdrop-filter: blur(12px);
}
.bubble-access-list button { min-height: 40px; display: flex; align-items: center; justify-content: space-between; gap: 8px; border: 1px solid transparent; border-radius: var(--s4j-radius-control); padding: 0 10px; color: var(--s4j-text-primary); background: var(--s4j-surface-overlay); cursor: pointer; font-size:var(--s4j-text-base); text-align: left; transition: border-color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo); }.bubble-access-list button:hover,.bubble-access-list button:focus-visible { border-color: color-mix(in srgb, var(--s4j-accent) 45%, transparent); background: var(--s4j-accent-bg); outline: none; box-shadow: var(--s4j-focus-ring); }.bubble-access-list button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }.bubble-access-list button strong { flex: 0 0 auto; color: var(--s4j-accent); font-family: var(--s4j-font-mono); font-variant-numeric: tabular-nums; font-size:var(--s4j-text-base); }
.bubble-tooltip {
  position: fixed;
  z-index: var(--z-index-content-overlay);
  min-width: 220px;
  max-width: 300px;
  padding: 10px 12px;
  border-radius: var(--s4j-radius-control);
  background: var(--s4j-surface-elevated);
  border: 1px solid var(--s4j-border);
  color: var(--s4j-text-primary);
  box-shadow: var(--s4j-shadow-panel);
  pointer-events: none;
  font-size:var(--s4j-text-base);
}
.tt-title {
  font-weight: 700;
  font-size:var(--s4j-text-base);
}
.tt-sep {
  height: 1px;
  background: var(--s4j-border);
  margin: 8px 0;
}
.tt-sub {
  color: var(--s4j-text-secondary);
  margin-bottom: 6px;
  font-size:var(--s4j-text-base);
}
.tt-item {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 5px;
}
.tt-rank {
  width: 16px;
  height: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--s4j-surface-overlay-strong);
  font-size:var(--s4j-text-sm);
  font-weight: 700;
  flex-shrink: 0;
}
.tt-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tt-score {
  color: var(--risk-extreme);
  font-weight: 700;
  flex-shrink: 0;
}
.tt-footer {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--s4j-border);
  color: var(--s4j-text-muted);
  font-size:var(--s4j-text-base);
  text-align: center;
}
</style>
