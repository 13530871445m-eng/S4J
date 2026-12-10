<script setup>
import { computed, defineAsyncComponent, ref } from 'vue'
import { useAccount } from '@/stores/account'

const emit = defineEmits(['imported'])
const DataImportPanel = defineAsyncComponent(() => import('./DataImportPanel.vue'))
const AiSettingsPanel = defineAsyncComponent(() => import('@/components/AiSettingsPanel.vue'))
const GnnTrainingPanel = defineAsyncComponent(() => import('@/components/GnnTrainingPanel.vue'))
const AlgorithmValidationPanel = defineAsyncComponent(() => import('@/components/AlgorithmValidationPanel.vue'))
const ValidationReviewWorkspace = defineAsyncComponent(() => import('@/components/validation/ValidationReviewWorkspace.vue'))
const UserManagementPanel = defineAsyncComponent(() => import('./UserManagementPanel.vue'))
const SpecialGasValidationReview = defineAsyncComponent(() => import('@/features/specialGas/pages/SpecialGasValidationReview.vue'))

const account = useAccount()
const activeTool = ref('')
const tools = computed(() => [
  account.hasPermission('data.import') && { key: 'data', title: '数据导入', description: '按需加载 Excel 解析与兼容数据迁移。' },
  account.hasPermission('validation.annotate') && { key: 'validation-review', title: '验证复核', description: '对照事故原文和两轮盲标结果，保存不可修改的人工裁决。' },
  account.hasPermission('validation.annotate') && { key: 'special-gas-validation', title: '特气专业复核', description: '复核特气双轮盲标结果，不显示未复核的算法答案。' },
  account.hasPermission('validation.read') && { key: 'validation', title: '算法与来源', description: '查看模型版本、发布状态和可核验来源。' },
  account.hasPermission('model.manage') && { key: 'gnn', title: 'GNN 管理', description: '独立查看依赖、训练任务与研究状态。' },
  account.hasPermission('model.manage') && { key: 'ai', title: 'AI 配置', description: '维护兼容接口配置，不影响核心证据链。' },
  account.hasPermission('users.manage') && { key: 'users', title: '用户管理', description: '维护本机账号、角色、状态与会话。' },
  account.hasPermission('system.manage') && { key: 'system', title: '系统设置', description: '查看运行边界、依赖和真实传感器接口预留。' }
].filter(Boolean))
const activeComponent = computed(() => ({
  data: DataImportPanel,
  'validation-review': ValidationReviewWorkspace,
  'special-gas-validation': SpecialGasValidationReview,
  validation: AlgorithmValidationPanel,
  gnn: GnnTrainingPanel,
  ai: AiSettingsPanel,
  users: UserManagementPanel
}[activeTool.value] || null))
const activeToolMetadata = computed(() => tools.value.find((item) => item.key === activeTool.value) || null)

function closeTool() { activeTool.value = '' }
function imported(count) { emit('imported', count); closeTool() }
</script>

<template>
  <section class="advanced-tools-workspace" aria-labelledby="advanced-tools-title">
    <template v-if="!activeTool">
      <header>
        <span>按需加载</span>
        <h1 id="advanced-tools-title">高级工具</h1>
        <p>重型依赖只在明确打开工具后加载，不进入默认工作台首屏。</p>
      </header>
      <div class="tool-grid">
        <button v-for="tool in tools" :key="tool.key" type="button" @click="activeTool = tool.key">
          <strong>{{ tool.title }}</strong><span>{{ tool.description }}</span>
        </button>
      </div>
    </template>

    <section v-else class="tool-detail" :aria-label="activeToolMetadata?.title || '高级工具详情'">
      <header class="tool-detail__bar">
        <button type="button" @click="closeTool">← 返回高级工具</button>
        <div><strong>{{ activeToolMetadata?.title }}</strong><span>{{ activeToolMetadata?.description }}</span></div>
      </header>
      <article v-if="activeTool === 'system'" class="system-boundary">
        <h2>第一阶段运行边界</h2>
        <p>当前使用明确标识的仿真遥测；真实 MQTT、HTTP、数据库和文件回放接口已预留，尚未连接现场设备。</p>
      </article>
      <component
        :is="activeComponent"
        v-else-if="activeComponent"
        :model-value="true"
        @update:model-value="closeTool"
        @imported="imported"
      />
    </section>
  </section>
</template>

<style scoped>
.advanced-tools-workspace { min-height: 100%; padding: 28px; color: var(--s4j-text-primary); background: var(--s4j-bg); }
header { max-width: 760px; } header span { color: var(--s4j-accent-hover); font-size: 13px; } h1 { margin: 5px 0 8px; font-size: 28px; } header p,.system-boundary p { margin: 0; color: var(--s4j-text-secondary); font-size: 14px; line-height: 1.65; }
.tool-grid { display: grid; grid-template-columns: repeat(auto-fit,minmax(220px,1fr)); gap: 16px; margin-top: 24px; }
.tool-grid button { min-height: 138px; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 20px; border: 1px solid var(--s4j-border); border-radius: 16px; color: inherit; background: var(--s4j-surface-overlay); cursor: pointer; text-align: left; }
.tool-grid button:hover,.tool-grid button:focus-visible { border-color: color-mix(in srgb, var(--s4j-accent) 55%, transparent); background: var(--s4j-accent-bg); outline: none; box-shadow: 0 0 0 3px color-mix(in srgb, var(--s4j-accent) 12%, transparent); }
.tool-grid strong { font-size: 16px; }.tool-grid span { color: var(--s4j-text-secondary); font-size: 13px; line-height: 1.55; }
.tool-detail { margin: -28px; min-height: calc(100vh - 72px); }
.tool-detail__bar { min-height: 62px; display: flex; align-items: center; gap: 16px; padding: 10px 24px; border-bottom: 1px solid var(--s4j-border); background: color-mix(in srgb, var(--s4j-surface) 72%, transparent); }
.tool-detail__bar button { min-height: 40px; padding: 0 14px; border: 1px solid var(--s4j-border); border-radius: 8px; background: var(--s4j-surface-overlay-strong); color: inherit; font-size: 14px; cursor: pointer; }
.tool-detail__bar button:hover,.tool-detail__bar button:focus-visible { border-color: color-mix(in srgb, var(--s4j-accent) 55%, transparent); outline: none; background: var(--s4j-accent-bg); }
.tool-detail__bar div { min-width: 0; display: grid; gap: 3px; }.tool-detail__bar strong { font-size: 14px; }.tool-detail__bar span { overflow: hidden; color: var(--s4j-text-secondary); font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.system-boundary { margin: 24px; padding: 20px; border: 1px solid var(--s4j-border); border-radius: 14px; background: var(--s4j-surface); }.system-boundary h2 { margin: 0 0 8px; font-size: 18px; }
</style>
