<script setup>
import { toastStore } from '@/services/toastStore.js'

const labels = {
  info: '提示',
  success: '成功',
  warning: '警告',
  error: '错误'
}
</script>

<template>
  <div class="s4j-toast-host">
    <article
      v-for="item in toastStore.state.items"
      :key="item.id"
      :class="['s4j-toast', `s4j-toast--${item.level}`]"
      :role="item.role"
      :data-level="item.level"
    >
      <span class="s4j-toast__label">{{ labels[item.level] || '提示' }}</span>
      <p>{{ item.message }}</p>
      <button type="button" class="s4j-toast__close" :aria-label="`关闭${labels[item.level] || '提示'}`" @click="toastStore.dismiss(item.id)">×</button>
    </article>
  </div>
</template>

<style scoped>
.s4j-toast-host {
  position: fixed;
  top: 16px;
  left: 50%;
  z-index: var(--z-index-notification);
  display: grid;
  gap: 8px;
  width: min(420px, calc(100vw - 32px));
  transform: translateX(-50%);
  pointer-events: none;
}
.s4j-toast {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-control);
  background: var(--s4j-surface-elevated);
  color: var(--s4j-text-primary);
  box-shadow: var(--s4j-shadow-card);
  pointer-events: auto;
}
.s4j-toast p { margin: 0; font-size: var(--s4j-text-md); line-height: var(--s4j-leading-normal); }
.s4j-toast__label {
  font-size: var(--s4j-text-sm);
  font-weight: var(--s4j-font-weight-bold);
  letter-spacing: 0.04em;
}
.s4j-toast--info { border-color: color-mix(in srgb, var(--s4j-accent) 45%, transparent); }
.s4j-toast--info .s4j-toast__label { color: var(--s4j-accent-soft); }
.s4j-toast--success { border-color: color-mix(in srgb, var(--s4j-success) 45%, transparent); }
.s4j-toast--success .s4j-toast__label { color: var(--risk-low); }
.s4j-toast--warning { border-color: color-mix(in srgb, var(--s4j-warning) 50%, transparent); }
.s4j-toast--warning .s4j-toast__label { color: var(--risk-medium); }
.s4j-toast--error { border-color: color-mix(in srgb, var(--s4j-danger) 50%, transparent); }
.s4j-toast--error .s4j-toast__label { color: var(--risk-high); }
.s4j-toast__close {
  min-width: 40px;
  min-height: 40px;
  border: 0;
  border-radius: var(--s4j-radius-control);
  background: transparent;
  color: var(--s4j-text-secondary);
  font-size:var(--s4j-text-2xl);
  cursor: pointer;
}
.s4j-toast__close:hover,
.s4j-toast__close:focus-visible { color: var(--s4j-text-primary); background: var(--s4j-surface-overlay-strong); }
</style>
