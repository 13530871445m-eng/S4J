<script setup>
import { ref, toRef } from 'vue'
import { useDialogA11y } from '@/composables/useDialogA11y.js'

const props = defineProps({ open: { type: Boolean, default: false }, title: { type: String, default: '' } })
const emit = defineEmits(['close'])
const dialogRef = ref(null)

useDialogA11y({
  openRef: toRef(props, 'open'),
  containerRef: dialogRef,
  onClose: () => emit('close'),
  initialFocusSelector: 'button[aria-label="关闭"]'
})
</script>

<template>
  <Teleport to="body">
    <Transition name="s4j-drawer-anim">
      <div v-if="open" class="drawer-layer" @click.self="emit('close')">
        <aside ref="dialogRef" class="s4j-drawer" role="dialog" aria-modal="true" :aria-label="title">
          <header><h2>{{ title }}</h2><button type="button" aria-label="关闭" @click="$emit('close')">×</button></header>
          <div class="drawer-body"><slot /></div>
          <footer v-if="$slots.footer"><slot name="footer" /></footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.drawer-layer { position:fixed; inset:0; z-index:var(--z-index-drawer); background:var(--s4j-scrim); }
.s4j-drawer { position:absolute; inset:0 0 0 auto; width:min(520px,92vw); display:flex; flex-direction:column; background:var(--s4j-surface); border-left:1px solid var(--s4j-border); box-shadow:var(--s4j-shadow-panel); }
.s4j-drawer header { display:flex; align-items:center; justify-content:space-between; padding:var(--s4j-space-4); border-bottom:1px solid var(--s4j-border); }
.s4j-drawer h2 { margin:0; font-size:var(--s4j-text-lg); font-weight:var(--s4j-font-weight-bold); letter-spacing:-0.01em; }
.s4j-drawer header button { border:0; background:transparent; color:var(--s4j-text-primary); font-size:var(--s4j-text-3xl); cursor:pointer; border-radius:var(--s4j-radius-control); }
.drawer-body { flex:1; min-height:0; overflow:auto; padding:var(--s4j-space-4); }
.s4j-drawer footer { padding:var(--s4j-space-4); border-top:1px solid var(--s4j-border); }
/* 滑入/滑出动画：spring 入场缓动，时长取 normal 档 */
.s4j-drawer-anim-enter-active,.s4j-drawer-anim-leave-active { transition:opacity var(--s4j-duration-normal) var(--s4j-ease-expo); }
.s4j-drawer-anim-enter-from,.s4j-drawer-anim-leave-to { opacity:0; }
.s4j-drawer-anim-enter-active .s4j-drawer { transition:transform var(--s4j-duration-slow) var(--s4j-ease-spring); }
.s4j-drawer-anim-leave-active .s4j-drawer { transition:transform var(--s4j-duration-normal) var(--s4j-ease-expo); }
.s4j-drawer-anim-enter-from .s4j-drawer,.s4j-drawer-anim-leave-to .s4j-drawer { transform:translateX(48px); }
</style>
