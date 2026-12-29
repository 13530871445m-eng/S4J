<script setup>
import { ref, watch } from 'vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  findingKind: { type: String, default: '' },
  findingRef: { type: String, default: '' },
  title: { type: String, default: '' },
  canWrite: { type: Boolean, default: false }
})
const emit = defineEmits(['close', 'promote-risk-point', 'promote-measure'])
const content = ref('')
watch(() => props.open, (open) => { if (open) content.value = props.title || '' })
</script>

<template>
  <div v-if="open" class="promote-modal" role="dialog" aria-modal="true" aria-labelledby="promote-title">
    <div class="promote-card">
      <h3 id="promote-title">转入台账</h3>
      <p>{{ title || findingRef }}</p>
      <label for="promote-content">整改说明</label>
      <input id="promote-content" v-model="content" type="text" />
      <div class="actions">
        <button v-if="canWrite" type="button" @click="emit('promote-risk-point', { findingKind, findingRef, name: content || title })">转风险点</button>
        <button v-if="canWrite" type="button" @click="emit('promote-measure', { findingKind, findingRef, content: content || title })">转整改项</button>
        <button type="button" @click="emit('close')">取消</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.promote-modal { position: fixed; inset: 0; display: grid; place-items: center; background: color-mix(in srgb, #000 35%, transparent); z-index: 40; }
.promote-card { width: min(480px, calc(100vw - 32px)); display: grid; gap: 10px; padding: 16px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); background: var(--s4j-surface); }
label { font-size: 16px; color: var(--s4j-text-secondary); }
input { min-height: 44px; padding: 0 10px; font-size: 16px; width: 100%; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
button { min-height: 40px; padding: 0 12px; }
</style>
