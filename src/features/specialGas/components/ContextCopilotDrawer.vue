<script setup>
import { onMounted, ref } from 'vue'
import { apiJson } from '@/services/apiClient.js'
import { notifyCaught, notifySuccess } from '@/services/notify.js'

const props = defineProps({ open: { type: Boolean, default: false }, runId: { type: String, default: '' }, canManage: { type: Boolean, default: false } })
const emit = defineEmits(['close'])
const status = ref({ available: false, cloudBlocked: true, models: [] })
const prompt = ref('')
const draft = ref(null)
const reviewer = ref('')
const busy = ref(false)

async function refresh() {
  status.value = await apiJson('/domains/special-gas/copilot/status')
}
async function lockCloud() {
  try {
    status.value = { ...status.value, ...(await apiJson('/domains/special-gas/copilot/cloud-blocked', { method: 'POST', body: JSON.stringify({ cloudBlocked: true }) })) }
    notifySuccess('已锁定 cloud-blocked，禁止云端出口')
  } catch (error) {
    notifyCaught(error, '涉密锁切换失败')
  }
}
async function ask() {
  busy.value = true
  try {
    const response = await apiJson('/domains/special-gas/copilot/chat', { method: 'POST', body: JSON.stringify({ prompt: prompt.value, runId: props.runId }) })
    draft.value = response.draft
  } catch (error) {
    notifyCaught(error, '副驾调用失败')
  } finally {
    busy.value = false
  }
}
async function approve() {
  try {
    const response = await apiJson('/domains/special-gas/copilot/approve', { method: 'POST', body: JSON.stringify({ draftId: draft.value?.id, reviewer: reviewer.value, confirm: 'APPROVE_COPILOT_WRITE' }) })
    draft.value = response.draft
    notifySuccess('已人工审批副驾草稿')
  } catch (error) {
    notifyCaught(error, '审批失败')
  }
}
onMounted(() => { refresh().catch(() => {}) })
</script>

<template>
  <aside v-if="open" class="copilot-drawer" aria-labelledby="copilot-title">
    <header>
      <h3 id="copilot-title">情境副驾</h3>
      <button type="button" aria-label="关闭" @click="emit('close')">关闭</button>
    </header>
    <p>只读发现本机 Ollama 127.0.0.1:11434。默认 cloud-blocked，写入必须人工审批。</p>
    <p>状态：{{ status.available ? '本机模型可用' : '本机模型不可用' }} · 涉密锁 {{ status.cloudBlocked ? '已锁定' : '未锁定' }}</p>
    <button v-if="canManage" type="button" @click="lockCloud">一键涉密锁死</button>
    <label for="copilot-prompt">提问</label>
    <textarea id="copilot-prompt" v-model="prompt" rows="4" />
    <button type="button" :disabled="busy || !prompt" @click="ask">生成本机草稿</button>
    <div v-if="draft" class="copilot-draft">
      <p>{{ draft.text }}</p>
      <label for="copilot-reviewer">审批人</label>
      <input id="copilot-reviewer" v-model="reviewer" />
      <button type="button" :disabled="!reviewer" @click="approve">人工审批写入</button>
    </div>
  </aside>
</template>

<style scoped>
.copilot-drawer { position: fixed; right: 16px; bottom: 16px; width: min(420px, calc(100vw - 32px)); max-height: 80vh; overflow: auto; padding: 16px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); background: var(--s4j-surface); z-index: 20; display: grid; gap: 8px; }
header { display: flex; justify-content: space-between; gap: 8px; }
h3 { margin: 0; }
label, p { font-size: 16px; }
textarea, input, button, select { font-size: 16px; min-height: 44px; }
textarea { min-height: 96px; padding: 8px; }
</style>
