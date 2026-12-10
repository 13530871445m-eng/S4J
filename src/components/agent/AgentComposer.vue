<script setup>
import { ref } from 'vue'

const props = defineProps({
  disabled: { type: Boolean, default: false },
  running: { type: Boolean, default: false }
})

const emit = defineEmits(['submit', 'cancel'])
const text = ref('')

function submit() {
  const value = text.value.trim()
  if (!value || props.disabled) return
  emit('submit', value)
  text.value = ''
}

function handleKeydown(event) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    submit()
  }
}
</script>

<template>
  <div class="agent-composer">
    <textarea
      v-model="text"
      class="composer-input"
      data-testid="composer-input"
      aria-label="向安全分析 Agent 提问"
      :disabled="disabled"
      :placeholder="running ? 'Agent 正在分析…' : '输入问题，回车发送，Shift+回车换行'"
      @keydown="handleKeydown"
    />
    <div class="composer-actions">
      <button
        v-if="running"
        type="button"
        class="cancel-btn"
        data-testid="cancel-run-btn"
        aria-label="取消当前运行"
        @click="emit('cancel')"
      >
        取消运行
      </button>
      <button
        type="button"
        class="send-btn"
        :disabled="disabled || !text.trim()"
        aria-label="发送消息"
        @click="submit"
      >
        发送
      </button>
    </div>
  </div>
</template>

<style scoped>
.agent-composer {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--s4j-border);
  background: color-mix(in srgb, var(--s4j-surface-muted) 72%, transparent);
}
.composer-input {
  width: 100%;
  min-height: 56px;
  max-height: 160px;
  padding: 10px 12px;
  border: 1px solid var(--s4j-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--s4j-surface) 80%, transparent);
  color: var(--s4j-text-primary);
  font-size: 14px;
  line-height: 1.5;
  resize: vertical;
  font-family: inherit;
}
.composer-input:focus-visible {
  border-color: color-mix(in srgb, var(--s4j-accent) 50%, transparent);
  outline: none;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--s4j-accent) 15%, transparent);
}
.composer-input:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.composer-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.cancel-btn {
  min-height: 36px;
  padding: 0 16px;
  border: 1px solid color-mix(in srgb, var(--risk-extreme) 40%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--risk-extreme) 12%, transparent);
  color: var(--risk-high);
  font-size: 13px;
  cursor: pointer;
}
.cancel-btn:hover,
.cancel-btn:focus-visible {
  background: color-mix(in srgb, var(--risk-extreme) 22%, transparent);
  outline: none;
}
.send-btn {
  min-height: 36px;
  padding: 0 18px;
  border: 1px solid color-mix(in srgb, var(--s4j-accent) 40%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--s4j-accent) 18%, transparent);
  color: var(--s4j-accent-soft);
  font-size: 13px;
  cursor: pointer;
}
.send-btn:hover:not(:disabled),
.send-btn:focus-visible:not(:disabled) {
  background: color-mix(in srgb, var(--s4j-accent) 30%, transparent);
  outline: none;
}
.send-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
