<script setup>
import { computed, ref, toRef } from 'vue'
import S4jButton from './S4jButton.vue'
import { nextFieldId } from './fieldIds.js'
import { useDialogA11y } from '@/composables/useDialogA11y.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '请确认' },
  message: { type: String, default: '' },
  confirmText: { type: String, default: '确认' },
  cancelText: { type: String, default: '取消' },
  danger: { type: Boolean, default: false },
  loading: { type: Boolean, default: false }
})

const emit = defineEmits(['confirm', 'cancel', 'update:open'])
const panelRef = ref(null)
const openRef = toRef(props, 'open')
const titleId = nextFieldId('s4j-confirm-title')
const messageId = nextFieldId('s4j-confirm-message')
const describedBy = computed(() => (props.message ? messageId : undefined))

function cancel() {
  if (props.loading) return
  emit('cancel')
  emit('update:open', false)
}

function confirm() {
  if (props.loading) return
  emit('confirm')
}

useDialogA11y({
  openRef,
  containerRef: panelRef,
  onClose: cancel,
  initialFocusSelector: '[data-testid="s4j-confirm-cancel"]'
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="s4j-confirm-layer" @click.self="cancel">
      <section
        ref="panelRef"
        class="s4j-confirm"
        role="alertdialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        :aria-describedby="describedBy"
      >
        <h2 :id="titleId">{{ title }}</h2>
        <p v-if="message" :id="messageId">{{ message }}</p>
        <footer>
          <S4jButton data-testid="s4j-confirm-cancel" :disabled="loading" @click="cancel">{{ cancelText }}</S4jButton>
          <S4jButton
            data-testid="s4j-confirm-accept"
            :variant="danger ? 'danger' : 'primary'"
            :loading="loading"
            @click="confirm"
          >{{ confirmText }}</S4jButton>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.s4j-confirm-layer {
  position: fixed;
  inset: 0;
  z-index: var(--z-index-modal);
  display: grid;
  place-items: center;
  padding: 24px;
  background: var(--s4j-scrim);
}
.s4j-confirm {
  width: min(440px, 100%);
  display: grid;
  gap: 12px;
  padding: 18px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-panel);
  background: var(--s4j-surface);
  box-shadow: var(--s4j-shadow-panel);
  color: var(--s4j-text-primary);
}
.s4j-confirm h2 { margin: 0; font-size: var(--s4j-text-2xl); font-weight: var(--s4j-font-weight-bold); }
.s4j-confirm p { margin: 0; color: var(--s4j-text-secondary); font-size: var(--s4j-text-md); line-height: var(--s4j-leading-relaxed); }
.s4j-confirm footer { display: flex; justify-content: flex-end; gap: 8px; }
</style>
