<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { nextFieldId } from '@/components/ui/fieldIds.js'

const props = defineProps({
  label: { type: String, default: '' },
  /** 关联控件 id，渲染为 label 的 for 属性（可访问性） */
  labelFor: { type: String, default: '' },
  required: { type: Boolean, default: false },
  /** 字段级错误文案（红字，role=alert） */
  error: { type: String, default: '' },
  /** 无错误时显示的辅助说明 */
  hint: { type: String, default: '' }
})

const fieldKey = props.labelFor || nextFieldId()
const errorId = computed(() => (props.error ? `${fieldKey}-error` : ''))
const hintId = computed(() => (!props.error && props.hint ? `${fieldKey}-hint` : ''))
const describedBy = computed(() => errorId.value || hintId.value)
const invalid = computed(() => Boolean(props.error))
const rootRef = ref(null)

function syncControlA11y() {
  const control = rootRef.value?.querySelector('input, select, textarea')
  if (!control) return
  if (!control.id) control.id = fieldKey
  if (describedBy.value) control.setAttribute('aria-describedby', describedBy.value)
  else control.removeAttribute('aria-describedby')
  if (invalid.value) control.setAttribute('aria-invalid', 'true')
  else control.removeAttribute('aria-invalid')
}

onMounted(() => { nextTick(syncControlA11y) })
watch(() => [props.error, props.hint], () => { nextTick(syncControlA11y) })
</script>

<template>
  <div ref="rootRef" class="s4j-form-field">
    <label v-if="label || $slots.label" class="s4j-form-field__label" :for="labelFor || fieldKey">
      <slot name="label">{{ label }}<i v-if="required" class="s4j-form-field__required">*</i></slot>
    </label>
    <slot :error-id="errorId" :invalid="invalid" :described-by="describedBy" />
    <p v-if="error" :id="errorId" class="s4j-form-field__error" role="alert">{{ error }}</p>
    <p v-else-if="hint" :id="hintId" class="s4j-form-field__hint">{{ hint }}</p>
  </div>
</template>

<style scoped>
.s4j-form-field { display: grid; gap: 6px; }
.s4j-form-field__label { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); }
.s4j-form-field__required { margin-left: 3px; color: var(--risk-extreme); font-style: normal; }
.s4j-form-field__error { margin: 0; color: var(--risk-high); font-size:var(--s4j-text-sm); line-height: 1.5; }
.s4j-form-field__hint { margin: 0; color: var(--s4j-text-muted); font-size:var(--s4j-text-sm); line-height: 1.5; }
</style>

<!-- 有意不使用 scoped：插槽内的 input/select/textarea 由父组件渲染，
     此处以 .s4j-form-field 命名空间统一承载三态配色（亮色主题下输入底自动白底） -->
<style>
.s4j-form-field input,
.s4j-form-field select,
.s4j-form-field textarea { min-height: var(--s4j-control-height); width: 100%; padding: 8px 11px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay-strong); color: var(--s4j-text-primary); font-size:var(--s4j-text-md); transition: border-color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo); }
.s4j-form-field input::placeholder,
.s4j-form-field textarea::placeholder { color: var(--s4j-text-muted); }
.s4j-form-field input:hover,
.s4j-form-field select:hover,
.s4j-form-field textarea:hover { border-color: var(--s4j-border-hover); }
.s4j-form-field input:focus,
.s4j-form-field select:focus,
.s4j-form-field textarea:focus { outline: none; border-color: var(--s4j-accent); box-shadow: var(--s4j-focus-ring); }
[data-theme='light'] .s4j-form-field input,
[data-theme='light'] .s4j-form-field select,
[data-theme='light'] .s4j-form-field textarea { background: var(--s4j-surface); }
</style>
