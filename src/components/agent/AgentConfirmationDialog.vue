<script setup>
import { computed, ref } from 'vue'
import { useDialogA11y } from '@/composables/useDialogA11y.js'

const props = defineProps({
  confirmation: { type: Object, required: true }
})

const emit = defineEmits(['accept', 'reject'])

const decided = ref(false)
const dialogRef = ref(null)
const dialogOpen = ref(true)

useDialogA11y({
  openRef: dialogOpen,
  containerRef: dialogRef,
  onClose: () => reject(),
  initialFocusSelector: '[data-testid="confirm-reject"]'
})

const isExpired = computed(() => {
  if (!props.confirmation?.expiresAt) return false
  try {
    return new Date(props.confirmation.expiresAt).getTime() < Date.now()
  } catch {
    return false
  }
})

const acceptDisabled = computed(() => decided.value || isExpired.value)
const rejectDisabled = computed(() => decided.value)

const riskLabel = computed(() => {
  const map = { low: '低风险', medium: '中风险', high: '高风险' }
  const raw = props.confirmation?.risk || '未知'
  const label = map[raw]
  return label ? `${label} (${raw})` : raw
})

const expiresLabel = computed(() => {
  if (!props.confirmation?.expiresAt) return '无时限'
  try {
    return new Date(props.confirmation.expiresAt).toLocaleString('zh-CN')
  } catch {
    return props.confirmation.expiresAt
  }
})

const actionLabel = computed(() => `确认执行 ${props.confirmation?.toolName || '操作'}`)

function accept() {
  if (acceptDisabled.value) return
  decided.value = true
  emit('accept', props.confirmation)
}

function reject() {
  if (rejectDisabled.value) return
  decided.value = true
  emit('reject', props.confirmation)
}
</script>

<template>
  <div
    ref="dialogRef"
    class="agent-confirmation-dialog"
    role="alertdialog"
    aria-labelledby="confirmation-title"
    aria-describedby="confirmation-impact"
  >
    <header class="confirmation-header">
      <h2 id="confirmation-title">需要确认：{{ confirmation.toolName }}</h2>
      <span class="confirmation-risk" :data-testid="`confirmation-risk`">{{ riskLabel }}</span>
    </header>

    <div class="confirmation-body">
      <p id="confirmation-impact" class="confirmation-impact">
        {{ confirmation.impact }}
      </p>

      <dl class="confirmation-meta">
        <div class="meta-row">
          <dt>过期时间</dt>
          <dd>{{ expiresLabel }}</dd>
        </div>
        <div class="meta-row">
          <dt>参数摘要</dt>
          <dd>{{ confirmation.argumentSummary || '—' }}</dd>
        </div>
      </dl>

      <p v-if="confirmation.idempotent" class="confirmation-idempotent" role="note">
        该操作不会因网络重试重复执行
      </p>

      <p v-if="isExpired" class="confirmation-expired" role="note">
        该确认已过期，无法执行。
      </p>
    </div>

    <footer class="confirmation-actions">
      <button
        type="button"
        class="reject-btn"
        data-testid="confirm-reject"
        :disabled="rejectDisabled"
        @click="reject"
      >拒绝</button>
      <button
        type="button"
        class="accept-btn"
        data-testid="confirm-accept"
        :disabled="acceptDisabled"
        @click="accept"
      >{{ actionLabel }}</button>
    </footer>
  </div>
</template>

<style scoped>
.agent-confirmation-dialog {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid color-mix(in srgb, var(--risk-medium) 40%, transparent);
  border-radius: var(--s4j-radius-panel);
  background: color-mix(in srgb, var(--s4j-surface) 90%, transparent);
}
.confirmation-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.confirmation-header h2 {
  margin: 0;
  font-size:var(--s4j-text-md);
  font-weight: 700;
  color: var(--s4j-text-primary);
}
.confirmation-risk {
  padding: 2px 10px;
  border: 1px solid color-mix(in srgb, var(--risk-extreme) 50%, transparent);
  border-radius: 999px;
  font-size:var(--s4j-text-xs);
  color: var(--risk-high);
  background: color-mix(in srgb, var(--risk-extreme) 12%, transparent);
}
.confirmation-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.confirmation-impact {
  margin: 0;
  font-size:var(--s4j-text-md);
  color: var(--s4j-text-primary);
  line-height: 1.5;
}
.confirmation-meta {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.meta-row {
  display: flex;
  gap: 8px;
  font-size:var(--s4j-text-sm);
}
.meta-row dt {
  flex: 0 0 70px;
  color: var(--s4j-text-secondary);
}
.meta-row dd {
  margin: 0;
  flex: 1;
  color: var(--s4j-text-primary);
  word-break: break-all;
}
.confirmation-idempotent {
  margin: 0;
  padding: 6px 10px;
  border: 1px solid color-mix(in srgb, var(--s4j-accent) 30%, transparent);
  border-radius: var(--s4j-radius-control);
  background: var(--s4j-accent-bg);
  color: var(--s4j-accent-soft);
  font-size:var(--s4j-text-sm);
}
.confirmation-expired {
  margin: 0;
  padding: 6px 10px;
  border: 1px solid color-mix(in srgb, var(--risk-extreme) 30%, transparent);
  border-radius: var(--s4j-radius-control);
  background: color-mix(in srgb, var(--risk-extreme) 8%, transparent);
  color: var(--risk-high);
  font-size:var(--s4j-text-sm);
}
.confirmation-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.reject-btn {
  min-height: 40px;
  padding: 0 16px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-control);
  background: transparent;
  color: var(--s4j-text-secondary);
  font-size:var(--s4j-text-base);
  cursor: pointer;
}
.reject-btn:hover:not(:disabled),
.reject-btn:focus-visible:not(:disabled) {
  border-color: color-mix(in srgb, var(--risk-extreme) 40%, transparent);
  color: var(--risk-high);
  outline: none;
}
.accept-btn {
  min-height: 40px;
  padding: 0 18px;
  border: 1px solid color-mix(in srgb, var(--s4j-accent) 40%, transparent);
  border-radius: var(--s4j-radius-control);
  background: color-mix(in srgb, var(--s4j-accent) 18%, transparent);
  color: var(--s4j-accent-soft);
  font-size:var(--s4j-text-base);
  font-weight: 600;
  cursor: pointer;
}
.accept-btn:hover:not(:disabled),
.accept-btn:focus-visible:not(:disabled) {
  background: color-mix(in srgb, var(--s4j-accent) 30%, transparent);
  outline: none;
}
.reject-btn:disabled,
.accept-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
