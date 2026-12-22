<script setup>
defineProps({
  title: { type: String, default: '' },
  /** 标题上方的小字眉标（如「日常安全分析 · 遥测闭环」） */
  eyebrow: { type: String, default: '' },
  /** 仪表编号标签（如 RISK-01），等宽大写渲染在标题区左侧；默认不渲染 */
  instrumentCode: { type: String, default: '' },
  /** 是否使用更紧凑的内边距 */
  compact: { type: Boolean, default: false },
  /** 去掉卡片边框/底色，仅保留分区结构（用于已自带容器底的面板） */
  bare: { type: Boolean, default: false }
})
</script>

<template>
  <section :class="['s4j-panel', { 's4j-panel--compact': compact, 's4j-panel--bare': bare }]">
    <header v-if="title || eyebrow || instrumentCode || $slots.title || $slots.tools" class="s4j-panel__header">
      <span v-if="instrumentCode" class="s4j-panel__instrument-code">{{ instrumentCode }}</span>
      <div class="s4j-panel__title">
        <slot name="title">
          <span v-if="eyebrow" class="s4j-panel__eyebrow">{{ eyebrow }}</span>
          <strong>{{ title }}</strong>
        </slot>
      </div>
      <div v-if="$slots.tools" class="s4j-panel__tools"><slot name="tools" /></div>
    </header>
    <div class="s4j-panel__body"><slot /></div>
    <footer v-if="$slots.footer" class="s4j-panel__footer"><slot name="footer" /></footer>
  </section>
</template>

<style scoped>
.s4j-panel { display: flex; flex-direction: column; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); background: var(--s4j-surface-card); box-shadow: var(--s4j-shadow-card); overflow: hidden; }
.s4j-panel--bare { border: 0; border-radius: 0; background: transparent; box-shadow: none; }
.s4j-panel__header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 13px 14px; border-bottom: 1px solid var(--s4j-border); box-shadow: inset 0 1px 0 var(--s4j-highlight-line); }
/* 仪表编号标签（§1.4）：等宽大写 11px 字距 0.08em */
.s4j-panel__instrument-code { flex: 0 0 auto; padding: 2px 7px; border: 1px solid var(--s4j-border); border-radius: 4px; font-family: var(--s4j-font-mono); font-size:var(--s4j-text-xs); font-weight: var(--s4j-font-weight-medium); letter-spacing: 0.08em; text-transform: uppercase; color: var(--s4j-instrument-label); }
.s4j-panel__title { display: grid; gap: 3px; min-width: 0; }
.s4j-panel__eyebrow { color: var(--s4j-accent-soft); font-size:var(--s4j-text-xs); letter-spacing: 0.04em; }
.s4j-panel__title strong { font-size:var(--s4j-text-md); color: var(--s4j-text-primary); }
.s4j-panel__tools { display: flex; flex: 0 0 auto; align-items: center; gap: 8px; }
.s4j-panel__body { flex: 1; min-height: 0; padding: 14px; }
.s4j-panel__footer { padding: 11px 14px; border-top: 1px solid var(--s4j-border); background: var(--s4j-surface-overlay); }
.s4j-panel--compact .s4j-panel__header { padding: 10px 12px; }
.s4j-panel--compact .s4j-panel__body { padding: 12px; }
.s4j-panel--compact .s4j-panel__footer { padding: 9px 12px; }
</style>
