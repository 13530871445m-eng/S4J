<script setup>
import { computed, defineAsyncComponent, ref } from 'vue'
import { useAccount } from '@/stores/account'

const emit = defineEmits(['imported', 'open-accident'])
const DataImportPanel = defineAsyncComponent(() => import('./DataImportPanel.vue'))
const AiSettingsPanel = defineAsyncComponent(() => import('@/components/AiSettingsPanel.vue'))
const GnnTrainingPanel = defineAsyncComponent(() => import('@/components/GnnTrainingPanel.vue'))
const AlgorithmValidationPanel = defineAsyncComponent(() => import('@/components/AlgorithmValidationPanel.vue'))
const ValidationReviewWorkspace = defineAsyncComponent(() => import('@/components/validation/ValidationReviewWorkspace.vue'))
const UserManagementPanel = defineAsyncComponent(() => import('./UserManagementPanel.vue'))
const SpecialGasValidationReview = defineAsyncComponent(() => import('@/features/specialGas/pages/SpecialGasValidationReview.vue'))
const AccidentCurationQueuePanel = defineAsyncComponent(() => import('./AccidentCurationQueuePanel.vue'))
const RiskPointWorkbenchPanel = defineAsyncComponent(() => import('./RiskPointWorkbenchPanel.vue'))

const account = useAccount()
const activeTool = ref('')
const toolGroups = computed(() => [
  {
    key: 'review',
    title: '数据与专家复核',
    items: [
      account.hasPermission('data.import') && { key: 'data', title: '数据导入', description: '按需加载 Excel 解析与兼容数据迁移。', status: '打开后加载' },
      account.hasPermission('workbench.read') && { key: 'curation', title: '档案补全队列', description: '列出缺少 AcciMap 编码、间接原因或归入其他的事故。', status: '人工补全' },
      account.hasPermission('data.import') && { key: 'risk-points', title: '风险点与 Bow-tie', description: '维护风险点、威胁和预防屏障。', status: '管控清单' },
      account.hasPermission('validation.annotate') && { key: 'validation-review', title: '验证复核', description: '对照事故原文和两轮盲标结果，保存不可修改的人工裁决。', status: '人工裁决' },
      account.hasPermission('validation.annotate') && { key: 'special-gas-validation', title: '特气专业复核', description: '复核特气双轮盲标结果，不显示未复核的算法答案。', status: '盲标对照' },
      account.hasPermission('validation.read') && { key: 'validation', title: '算法与来源', description: '查看模型版本、发布状态和可核验来源。', status: '只读核验' },
      account.hasPermission('model.manage') && { key: 'gnn', title: 'GNN 管理', description: '查看训练依赖和在线推理是否可用。没有本机模型时，相似检索保持原因重叠。', status: '研究状态' }
    ].filter(Boolean)
  },
  {
    key: 'admin',
    title: '系统与权限管理',
    items: [
      account.hasPermission('model.manage') && { key: 'ai', title: 'AI 配置', description: '维护兼容接口配置，不影响核心证据链。', status: '接口配置' },
      account.hasPermission('users.manage') && { key: 'users', title: '用户管理', description: '维护本机账号、角色、状态与会话。', status: '账号与会话' },
      account.hasPermission('system.manage') && { key: 'system', title: '系统设置', description: '查看运行边界、依赖和真实传感器接口预留。', status: '运行边界' }
    ].filter(Boolean)
  }
].filter((group) => group.items.length))
const tools = computed(() => toolGroups.value.flatMap((group) => group.items))
const activeComponent = computed(() => ({
  data: DataImportPanel,
  curation: AccidentCurationQueuePanel,
  'risk-points': RiskPointWorkbenchPanel,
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
        <h2 id="advanced-tools-title">高级工具</h2>
        <p>重型依赖只在明确打开工具后加载，不进入默认工作台首屏。</p>
      </header>
      <section v-for="group in toolGroups" :key="group.key" class="tool-group">
        <h3>{{ group.title }}</h3>
        <div class="tool-grid">
          <button v-for="tool in group.items" :key="tool.key" type="button" class="tool-card" @click="activeTool = tool.key">
            <strong>{{ tool.title }}</strong>
            <span>{{ tool.description }}</span>
            <small>{{ tool.status }}</small>
          </button>
        </div>
      </section>
    </template>

    <section v-else class="tool-detail" :aria-label="activeToolMetadata?.title || '高级工具详情'">
      <header class="tool-detail__bar">
        <button type="button" @click="closeTool">← 返回高级工具</button>
        <div><strong>{{ activeToolMetadata?.title }}</strong><span>{{ activeToolMetadata?.description }}</span></div>
      </header>
      <article v-if="activeTool === 'system'" class="system-boundary">
        <h2>第一阶段运行边界</h2>
        <p>当前默认使用明确标识的仿真遥测。OPC UA、Modbus、MQTT 适配器已实现，但只有配置了现场端点后才会连接；未配置时保持断开，不会把仿真值写成现场观测。</p>
      </article>
      <component
        :is="activeComponent"
        v-else-if="activeComponent"
        :model-value="true"
        :can-delete="account.hasPermission('data.clear')"
        @update:model-value="closeTool"
        @imported="imported"
        @open-accident="(id) => { emit('open-accident', id); closeTool() }"
      />
    </section>
  </section>
</template>

<style scoped>
.advanced-tools-workspace { min-height: 100%; padding: 28px; color: var(--s4j-text-primary); background: var(--s4j-bg); }
header { max-width: 760px; } header span { color: var(--s4j-accent-hover); font-size:var(--s4j-text-base); } h2 { margin: 2px 0 6px; font-size: var(--s4j-text-lg); } header p,.system-boundary p { margin: 0; color: var(--s4j-text-secondary); font-size:var(--s4j-text-md); line-height: 1.65; }
.tool-group { margin-top: 22px; }.tool-group h3 { margin: 0 0 10px; font-size: var(--s4j-text-md); }
.tool-grid { display: grid; grid-template-columns: repeat(auto-fit,minmax(220px,1fr)); gap: 16px; }
.tool-card { min-height: 138px; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; width: 100%; padding: 20px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); color: inherit; background: var(--s4j-surface); box-shadow: var(--s4j-shadow-card); cursor: pointer; text-align: left; }
.tool-card small { color: var(--s4j-accent-soft); }
.tool-grid button:hover,.tool-grid button:focus-visible { border-color: color-mix(in srgb, var(--s4j-accent) 55%, transparent); background: var(--s4j-accent-bg); outline: none; box-shadow: 0 0 0 3px color-mix(in srgb, var(--s4j-accent) 12%, transparent); }
.tool-grid strong { font-size:var(--s4j-text-lg); }.tool-grid span { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); line-height: 1.55; }
.tool-detail { margin: -28px; min-height: calc(100vh - 72px); }
.tool-detail__bar { min-height: 62px; display: flex; align-items: center; gap: 16px; padding: 10px 24px; border-bottom: 1px solid var(--s4j-border); background: color-mix(in srgb, var(--s4j-surface) 72%, transparent); }
.tool-detail__bar button { min-height: 40px; padding: 0 14px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay-strong); color: inherit; font-size:var(--s4j-text-md); cursor: pointer; }
.tool-detail__bar button:hover,.tool-detail__bar button:focus-visible { border-color: color-mix(in srgb, var(--s4j-accent) 55%, transparent); outline: none; background: var(--s4j-accent-bg); }
.tool-detail__bar div { min-width: 0; display: grid; gap: 3px; }.tool-detail__bar strong { font-size:var(--s4j-text-md); }.tool-detail__bar span { overflow: hidden; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); text-overflow: ellipsis; white-space: nowrap; }
.system-boundary { margin: 24px; padding: 20px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); background: var(--s4j-surface); }.system-boundary h2 { margin: 0 0 8px; font-size: var(--s4j-text-lg); }
</style>
