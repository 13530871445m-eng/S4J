<script setup>
defineProps({
  /** primary / ghost / subtle / danger；secondary 为历史别名（等价 subtle） */
  variant: { type: String, default: 'secondary' },
  /** md（默认 44px）/ sm（36px 紧凑场景） */
  size: { type: String, default: 'md' },
  loading: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  type: { type: String, default: 'button' }
})
defineEmits(['click'])
</script>

<template>
  <button :type="type" :class="['s4j-button', variant, `s4j-button--${size}`]" :disabled="disabled || loading" @click="$emit('click', $event)">
    <span v-if="loading" class="spinner" aria-hidden="true" />
    <slot v-else name="icon" />
    <slot>{{ loading ? '处理中…' : '' }}</slot>
  </button>
</template>

<style scoped>
.s4j-button { min-height:44px; display:inline-flex; align-items:center; justify-content:center; gap:7px; padding:0 14px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); background:var(--s4j-surface-overlay-strong); color:var(--s4j-text-primary); font-size:var(--s4j-text-md); font-weight:var(--s4j-font-weight-medium); cursor:pointer; transition:background var(--s4j-duration-fast) var(--s4j-ease-expo), border-color var(--s4j-duration-fast) var(--s4j-ease-expo), transform var(--s4j-duration-fast) var(--s4j-ease-expo); }
.s4j-button--sm { min-height:40px; padding:0 10px; font-size:var(--s4j-text-base); }
.s4j-button:hover:not(:disabled) { border-color:var(--s4j-border-hover); transform:translateY(-1px); }
.s4j-button:active:not(:disabled) { transform:translateY(0); }
.s4j-button:focus-visible { outline:none; box-shadow:var(--s4j-focus-ring); }
/* primary：信号橙实底 + 对比度文字（WCAG AA，禁用白字） */
.s4j-button.primary { border-color:transparent; background:var(--s4j-accent); color:var(--s4j-accent-contrast); }
.s4j-button.primary:hover:not(:disabled) { border-color:transparent; background:var(--s4j-accent-hover); }
/* ghost：透明底描边 */
.s4j-button.ghost { background:transparent; color:var(--s4j-text-secondary); }
.s4j-button.ghost:hover:not(:disabled) { color:var(--s4j-text-primary); background:var(--s4j-surface-overlay); }
/* subtle / secondary（历史默认）：弱底填充 */
.s4j-button.subtle, .s4j-button.secondary { background:var(--s4j-surface-overlay-strong); }
/* danger：重大风险语义色软底 */
.s4j-button.danger { border-color:color-mix(in srgb, var(--s4j-danger) 45%, transparent); background:color-mix(in srgb, var(--s4j-danger) 12%, transparent); color:var(--risk-high); }
.s4j-button.danger:hover:not(:disabled) { border-color:color-mix(in srgb, var(--s4j-danger) 70%, transparent); }
.s4j-button:disabled { cursor:not-allowed; opacity:.5; transform:none; }
.spinner { width:13px; height:13px; border:2px solid currentColor; border-right-color:transparent; border-radius:50%; animation:spin .8s linear infinite; }
@keyframes spin{to{transform:rotate(360deg)}}
</style>
