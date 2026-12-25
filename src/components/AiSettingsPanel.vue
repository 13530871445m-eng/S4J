<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useAiSettingsStore } from '@/stores/aiSettings.js'
import { shouldUseReasoningEffort } from '@shared/config/aiConfig.js'
import S4jLoading from '@/components/ui/S4jLoading.vue'
import S4jConfirmDialog from '@/components/ui/S4jConfirmDialog.vue'
import { notifyError, notifySuccess } from '@/services/notify.js'

const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false
  },
  inline: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['update:modelValue'])

const store = useAiSettingsStore()
const form = reactive({
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  model: '',
  apiKey: '',
  reasoningEffort: 'medium'
})

const profileForm = reactive({
  name: '',
  providerType: 'openai-responses',
  baseUrl: 'https://api.openai.com/v1',
  model: '',
  apiKey: '',
  isPrimary: false,
  isFallback: false,
  enabled: true
})

const testResults = ref({})
const testing = ref({})
const pendingDelete = ref(null)

// v1.2（C5）：动态提示用户 reasoning_effort 是否对当前模型生效
const reasoningSupported = computed(() => shouldUseReasoningEffort(form.model))

const PROVIDER_TYPE_LABELS = {
  mock: 'Mock',
  'openai-responses': 'OpenAI Responses',
  'openai-chat': 'OpenAI Chat',
  'openai-compatible': 'OpenAI 兼容',
  ollama: 'Ollama'
}

function close() {
  emit('update:modelValue', false)
}

function applyConfig(config) {
  form.provider = config?.provider || 'openai'
  form.baseUrl = config?.baseUrl || 'https://api.openai.com/v1'
  form.model = config?.model || ''
  form.apiKey = ''
  form.reasoningEffort = config?.reasoningEffort || 'medium'
}

async function loadConfig() {
  try {
    const config = await store.load()
    applyConfig(config)
  } catch (error) {
    notifyError(error.message || '加载 AI 配置失败')
  }
}

async function loadProfiles() {
  try {
    await store.loadProfiles()
  } catch (error) {
    notifyError(error.message || '加载 Provider 列表失败')
  }
}

async function saveConfig() {
  try {
    const payload = {
      provider: form.provider.trim(),
      baseUrl: form.baseUrl.trim(),
      model: form.model.trim(),
      reasoningEffort: form.reasoningEffort
    }

    if (form.apiKey.trim()) {
      payload.apiKey = form.apiKey.trim()
    }

    await store.save(payload)
    notifySuccess('AI 配置已保存')
    form.apiKey = ''
  } catch (error) {
    notifyError(error.message || '保存 AI 配置失败')
  }
}

async function addProfile() {
  try {
    const payload = {
      name: profileForm.name.trim(),
      providerType: profileForm.providerType,
      baseUrl: profileForm.baseUrl.trim(),
      model: profileForm.model.trim(),
      isPrimary: profileForm.isPrimary,
      isFallback: profileForm.isFallback,
      enabled: profileForm.enabled
    }
    if (profileForm.apiKey.trim()) {
      payload.apiKey = profileForm.apiKey.trim()
    }
    await store.createProfile(payload)
    notifySuccess('Provider 已添加')
    profileForm.name = ''
    profileForm.model = ''
    profileForm.apiKey = ''
    profileForm.isPrimary = false
    profileForm.isFallback = false
  } catch (error) {
    notifyError(error.message || '添加 Provider 失败')
  }
}

async function testProfile(profileId) {
  testing.value[profileId] = true
  try {
    const result = await store.testProfile(profileId)
    testResults.value[profileId] = result
  } catch (error) {
    testResults.value[profileId] = { reachable: false, error: error.message }
    notifyError(error.message || '测试失败')
  } finally {
    testing.value[profileId] = false
  }
}

async function toggleProfile(profile) {
  try {
    await store.patchProfile(profile.id, { enabled: !profile.enabled })
  } catch (error) {
    notifyError(error.message || '切换状态失败')
  }
}

function askRemoveProfile(profile) {
  pendingDelete.value = profile
}

async function confirmRemoveProfile() {
  const profile = pendingDelete.value
  pendingDelete.value = null
  if (!profile) return
  try {
    await store.removeProfile(profile.id)
    notifySuccess('Provider 已删除')
  } catch (error) {
    notifyError(error.message || '删除失败')
  }
}

function capabilityChips(profile) {
  const chips = []
  if (profile.isPrimary) chips.push('主')
  if (profile.isFallback) chips.push('备')
  if (profile.hasSecret) chips.push('密钥已设')
  else chips.push('无密钥')
  if (!profile.enabled) chips.push('已禁用')
  return chips
}

watch(
  () => props.modelValue || props.inline,
  (visible) => {
    if (visible) {
      loadConfig()
      loadProfiles()
    }
  },
  { immediate: true }
)
</script>

<template>
  <div v-if="modelValue || inline" :class="inline ? 'panel-inline' : 'panel-overlay'" @click.self="!inline && close()">
    <div class="panel-card">
      <div class="panel-header">
        <span>AI 配置</span>
        <button v-if="!inline" class="close-btn" @click="close">×</button>
      </div>

      <div class="panel-body">
        <!-- Provider Profile 列表 -->
        <div class="section-title">Provider 配置</div>
        <div v-if="store.profiles.length === 0" class="hint-box">
          尚未配置 Provider Profile。Agent 运行时将回退到 Mock Provider；旧 AI 端点将回退到下方兼容配置或本地统计。
        </div>
        <div v-else class="profile-list">
          <div v-for="p in store.profiles" :key="p.id" class="profile-card">
            <div class="profile-head">
              <span class="profile-name">{{ p.name }}</span>
              <span class="chip type-chip">{{ PROVIDER_TYPE_LABELS[p.providerType] || p.providerType }}</span>
              <span
                v-for="chip in capabilityChips(p)"
                :key="chip"
                class="chip"
                :class="{ 'chip-primary': chip === '主', 'chip-fallback': chip === '备', 'chip-warn': chip === '已禁用' || chip === '无密钥' }"
              >{{ chip }}</span>
            </div>
            <div class="profile-meta">
              <span>模型：{{ p.model || '—' }}</span>
              <span>地址：{{ p.baseUrl || '—' }}</span>
            </div>
            <div class="profile-actions">
              <button class="mini-btn" :disabled="testing[p.id]" @click="testProfile(p.id)">
                {{ testing[p.id] ? '测试中…' : '测试' }}
              </button>
              <button class="mini-btn" @click="toggleProfile(p)">{{ p.enabled ? '禁用' : '启用' }}</button>
              <button class="mini-btn danger" @click="askRemoveProfile(p)">删除</button>
            </div>
            <div v-if="testResults[p.id]" class="test-result" :class="{ ok: testResults[p.id].reachable, fail: !testResults[p.id].reachable }">
              <span>{{ testResults[p.id].reachable ? '✓ 可达' : '✗ 不可达' }}</span>
              <span v-if="testResults[p.id].latencyMs != null">{{ testResults[p.id].latencyMs }}ms</span>
              <span v-if="testResults[p.id].error">{{ testResults[p.id].error }}</span>
            </div>
          </div>
        </div>

        <!-- 新增 Provider 表单 -->
        <details class="add-profile">
          <summary class="add-profile-summary">+ 添加 Provider</summary>
          <label class="field-label">
            名称
            <input v-model="profileForm.name" class="field-input" type="text" placeholder="我的 OpenAI" />
          </label>
          <label class="field-label">
            类型
            <select v-model="profileForm.providerType" class="field-input">
              <option value="openai-responses">OpenAI Responses</option>
              <option value="openai-chat">OpenAI Chat Completions</option>
              <option value="openai-compatible">OpenAI 兼容端点</option>
              <option value="ollama">Ollama（本地）</option>
              <option value="mock">Mock（测试用）</option>
            </select>
          </label>
          <label class="field-label">
            接口地址
            <input v-model="profileForm.baseUrl" class="field-input" type="text" placeholder="https://api.openai.com/v1" />
          </label>
          <label class="field-label">
            模型
            <input v-model="profileForm.model" class="field-input" type="text" placeholder="gpt-4o" />
          </label>
          <label class="field-label">
            API Key
            <input v-model="profileForm.apiKey" class="field-input" type="password" placeholder="留空则不设置密钥" />
          </label>
          <div class="checkbox-row">
            <label><input v-model="profileForm.isPrimary" type="checkbox" /> 主</label>
            <label><input v-model="profileForm.isFallback" type="checkbox" /> 备</label>
            <label><input v-model="profileForm.enabled" type="checkbox" /> 启用</label>
          </div>
          <button class="primary-btn" @click="addProfile">添加</button>
        </details>

        <div class="section-divider"></div>

        <!-- 旧兼容配置 -->
        <div class="section-title">兼容配置（旧 /api/ai/* 端点）</div>
        <div v-if="store.loading" class="status-box"><S4jLoading text="正在加载配置…" /></div>

        <template v-else>
          <label class="field-label">
            服务提供方
            <input v-model="form.provider" class="field-input" type="text" placeholder="openai" />
          </label>

          <label class="field-label">
            接口地址
            <input v-model="form.baseUrl" class="field-input" type="text" placeholder="https://api.openai.com/v1" />
          </label>

          <label class="field-label">
            模型
            <input v-model="form.model" class="field-input" type="text" placeholder="填写兼容 OpenAI API 的模型 ID" />
          </label>

          <label class="field-label">
            API Key
            <input v-model="form.apiKey" class="field-input" type="password" placeholder="留空则保留当前密钥" />
          </label>

          <label class="field-label">
            推理强度
            <select v-model="form.reasoningEffort" class="field-input" :disabled="!reasoningSupported">
              <option value="minimal">最小</option>
              <option value="low">低</option>
              <option value="medium">中</option>
              <option value="high">高</option>
            </select>
            <small v-if="!reasoningSupported" class="field-hint">
              当前模型不支持 reasoning_effort（仅 OpenAI o1/o3/o4 系列生效），该参数将被忽略。
            </small>
          </label>

          <div class="hint-box">
            如果不想覆盖当前密钥，请将 API Key 留空。配置了 Provider Profile 后，旧端点将优先走新适配器。
          </div>
        </template>
      </div>

      <div class="panel-footer">
        <button class="ghost-btn" @click="loadConfig" :disabled="store.loading">刷新</button>
        <button class="primary-btn" @click="saveConfig" :disabled="store.loading">
          {{ store.loading ? '保存中...' : '保存兼容配置' }}
        </button>
      </div>
    </div>
  </div>
  <S4jConfirmDialog
    :open="Boolean(pendingDelete)"
    title="删除 AI 配置"
    :message="pendingDelete ? `将删除配置「${pendingDelete.name || '未命名配置'}」。删除后当前页面无法恢复该配置。` : ''"
    confirm-text="删除"
    cancel-text="取消"
    danger
    @confirm="confirmRemoveProfile"
    @cancel="pendingDelete = null"
  />
</template>

<style scoped>
.panel-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-index-system-panel);
  display: flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, var(--s4j-surface) 40%, transparent);
  backdrop-filter: blur(6px);
}

.panel-inline {
  width: 100%;
  padding: 20px 24px 28px;
}

.panel-card {
  width: min(560px, calc(100vw - 32px));
  max-height: calc(100vh - 40px);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  border-radius: 18px;
  background: var(--s4j-white);
  border: 1px solid color-mix(in srgb, var(--s4j-text-soft) 90%, transparent);
  box-shadow: 0 24px 48px color-mix(in srgb, var(--s4j-surface) 20%, transparent);
}

.panel-inline .panel-card {
  width: 100%;
  max-width: 960px;
  max-height: none;
  margin: 0 auto;
  box-shadow: var(--s4j-shadow-card);
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 18px;
  color: var(--s4j-white);
  background: linear-gradient(135deg, var(--s4j-accent), var(--s4j-accent));
}

.close-btn {
  border: none;
  background: transparent;
  color: inherit;
  font-size:var(--s4j-text-3xl);
  cursor: pointer;
}

.panel-body {
  padding: 18px;
  overflow-y: auto;
}

.section-title {
  font-size:var(--s4j-text-md);
  font-weight: 700;
  color: var(--s4j-surface-elevated);
  margin-bottom: 10px;
}

.section-divider {
  height: 1px;
  background: var(--s4j-text-primary);
  margin: 18px 0;
}

.profile-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 14px;
}

.profile-card {
  padding: 12px 14px;
  border-radius: var(--s4j-radius-panel);
  border: 1px solid var(--s4j-text-soft);
  background: var(--s4j-text-primary);
}

.profile-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 6px;
}

.profile-name {
  font-weight: 600;
  font-size:var(--s4j-text-base);
  color: var(--s4j-surface-elevated);
}

.chip {
  display: inline-block;
  padding: 2px 8px;
  border-radius: var(--s4j-radius-control);
  font-size:var(--s4j-text-xs);
  font-weight: 600;
  background: var(--s4j-text-primary);
  color: var(--s4j-text-muted);
}

.type-chip {
  background: var(--s4j-accent-soft);
  color: var(--s4j-accent);
}

.chip-primary {
  background: var(--risk-medium);
  color: var(--risk-medium);
}

.chip-fallback {
  background: var(--s4j-text-soft);
  color: var(--s4j-accent);
}

.chip-warn {
  background: var(--risk-high);
  color: var(--risk-extreme);
}

.profile-meta {
  display: flex;
  gap: 16px;
  font-size:var(--s4j-text-sm);
  color: var(--s4j-text-muted);
  margin-bottom: 8px;
}

.profile-actions {
  display: flex;
  gap: 6px;
}

.mini-btn {
  padding: 4px 10px;
  border-radius: var(--s4j-radius-control);
  border: 1px solid var(--s4j-text-soft);
  background: var(--s4j-white);
  color: var(--s4j-surface-elevated);
  font-size:var(--s4j-text-sm);
  cursor: pointer;
}

.mini-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.mini-btn.danger {
  color: var(--risk-extreme);
  border-color: var(--risk-high);
}

.test-result {
  margin-top: 8px;
  padding: 6px 10px;
  border-radius: var(--s4j-radius-control);
  font-size:var(--s4j-text-sm);
  display: flex;
  gap: 12px;
}

.test-result.ok {
  background: var(--risk-low);
  color: var(--risk-low);
}

.test-result.fail {
  background: var(--risk-high);
  color: var(--risk-extreme);
}

.add-profile {
  margin-bottom: 14px;
}

.add-profile-summary {
  cursor: pointer;
  font-size:var(--s4j-text-base);
  font-weight: 600;
  color: var(--s4j-accent);
  margin-bottom: 8px;
}

.checkbox-row {
  display: flex;
  gap: 16px;
  margin-bottom: 10px;
  font-size:var(--s4j-text-base);
  color: var(--s4j-surface-elevated);
}

.checkbox-row label {
  display: flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}

.field-label {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 14px;
  font-size:var(--s4j-text-base);
  font-weight: 600;
  color: var(--s4j-surface-elevated);
}

.field-input {
  width: 100%;
  min-height: 42px;
  padding: 10px 12px;
  border-radius: var(--s4j-radius-control);
  border: 1px solid var(--s4j-text-soft);
  background: var(--s4j-white);
  color: var(--s4j-surface-elevated);
}

.field-input:disabled {
  background: var(--s4j-text-primary);
  color: var(--s4j-text-secondary);
  cursor: not-allowed;
}

.field-hint {
  margin-top: 2px;
  font-size:var(--s4j-text-xs);
  font-weight: 500;
  color: var(--risk-medium);
  line-height: 1.5;
}

.hint-box,
.status-box {
  padding: 12px 14px;
  border-radius: var(--s4j-radius-panel);
  font-size:var(--s4j-text-base);
  line-height: 1.6;
  color: var(--s4j-text-secondary);
  background: var(--s4j-text-primary);
}

.panel-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 16px 18px;
  border-top: 1px solid var(--s4j-text-primary);
  background: var(--s4j-text-primary);
}

.ghost-btn,
.primary-btn {
  min-height: 40px;
  padding: 0 16px;
  border-radius: var(--s4j-radius-control);
  border: 1px solid transparent;
  font-weight: 600;
  cursor: pointer;
}

.ghost-btn {
  color: var(--s4j-surface-elevated);
  border-color: var(--s4j-text-soft);
  background: var(--s4j-white);
}

.primary-btn {
  color: var(--s4j-white);
  background: linear-gradient(135deg, var(--s4j-accent), var(--s4j-accent));
}
</style>
