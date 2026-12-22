<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useAccount } from '@/stores/account'

const props = defineProps({
  initialTool: { type: String, default: '' }
})
const emit = defineEmits(['imported', 'open-accident', 'queue-session'])
const DataImportPanel = defineAsyncComponent(() => import('./DataImportPanel.vue'))
const AiSettingsPanel = defineAsyncComponent(() => import('@/components/AiSettingsPanel.vue'))
const GnnTrainingPanel = defineAsyncComponent(() => import('@/components/GnnTrainingPanel.vue'))
const AlgorithmValidationPanel = defineAsyncComponent(() => import('@/components/AlgorithmValidationPanel.vue'))
const ValidationReviewWorkspace = defineAsyncComponent(() => import('@/components/validation/ValidationReviewWorkspace.vue'))
const UserManagementPanel = defineAsyncComponent(() => import('./UserManagementPanel.vue'))
const SpecialGasValidationReview = defineAsyncComponent(() => import('@/features/specialGas/pages/SpecialGasValidationReview.vue'))
const AccidentCurationQueuePanel = defineAsyncComponent(() => import('./AccidentCurationQueuePanel.vue'))
const GoldCaseReviewPanel = defineAsyncComponent(() => import('./GoldCaseReviewPanel.vue'))
const SourceBackedReviewPanel = defineAsyncComponent(() => import('./SourceBackedReviewPanel.vue'))
const RiskPointWorkbenchPanel = defineAsyncComponent(() => import('./RiskPointWorkbenchPanel.vue'))

const account = useAccount()
const activeTool = ref('')
const toolGroups = computed(() => [
  {
    key: 'review',
    title: '数据与专家复核',
    items: [
      account.hasPermission('data.import') && { key: 'data', title: '数据导入', description: '按需加载 Excel 解析与兼容数据迁移。', status: '打开后加载' },
      account.hasPermission('workbench.read') && { key: 'curation', title: '档案补全队列', description: '按四层覆盖、间接原因和 GB 6441 其他筛选待补全事故，并可显式回写正式快照。', status: '人工补全' },
      account.hasPermission('workbench.read') && { key: 'gold-cases', title: '金标案例复核', description: '对照原文查看来源链接、待复核草稿和空白字段，确认后才回写运行库。', status: '人工复核' },
      account.hasPermission('workbench.read') && { key: 'source-backed', title: '原文补档复核', description: '对照官方摘要查看金标队列以外的补档草稿，确认后才回写运行库。', status: '原文复核' },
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
  'gold-cases': GoldCaseReviewPanel,
  'source-backed': SourceBackedReviewPanel,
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

watch(() => props.initialTool, (tool) => {
  if (tool) activeTool.value = tool
}, { immediate: true })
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
        :can-edit="account.hasPermission('data.edit')"
        @update:model-value="closeTool"
        @imported="imported"
        @queue-session="(session) => emit('queue-session', session)"
        @open-accident="(id) => { emit('open-accident', id); closeTool() }"
      />
    </section>
  </section>
</template>

<style scoped>
.advanced-tools-workspace { min-height: 100%; padding: 24px 26px 32px; color: var(--s4j-text-primary); background: transparent; }
header { max-width: 760px; }
header span { color: var(--s4j-accent); font-family: var(--s4j-font-mono); font-size: var(--s4j-text-xs); letter-spacing: 0.08em; }
h2 { margin: 4px 0 6px; font-size: var(--s4j-text-2xl); font-weight: var(--s4j-font-weight-bold); letter-spacing: -0.015em; }
header p, .system-boundary p { margin: 0; color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); line-height: 1.65; }
.tool-group { margin-top: 24px; }
.tool-group h3 {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--s4j-border);
  font-size: var(--s4j-text-md);
  font-weight: var(--s4j-font-weight-bold);
  color: var(--s4j-text-primary);
}
.tool-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 14px; }
.tool-card {
  position: relative;
  min-height: 142px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 18px 20px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-panel);
  color: inherit;
  background: var(--s4j-surface-card);
  box-shadow: var(--s4j-shadow-card), inset 0 1px 0 var(--s4j-highlight-line);
  cursor: pointer;
  text-align: left;
  transition: transform var(--s4j-duration-fast) var(--s4j-ease-expo), border-color var(--s4j-duration-fast) var(--s4j-ease-expo), box-shadow var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.tool-card small {
  margin-top: auto;
  padding: 3px 9px;
  border: 1px solid var(--s4j-accent-border);
  border-radius: 999px;
  background: var(--s4j-accent-bg);
  color: var(--s4j-accent-soft);
  font-size: var(--s4j-text-xs);
  font-weight: var(--s4j-font-weight-medium);
}
.tool-grid button:hover, .tool-grid button:focus-visible {
  border-color: var(--s4j-accent-border);
  background: linear-gradient(180deg, var(--s4j-accent-bg), transparent 55%), var(--s4j-surface-card);
  outline: none;
  transform: translateY(-2px);
  box-shadow: var(--s4j-shadow-hover);
}
.tool-grid button:focus-visible { box-shadow: var(--s4j-focus-ring); }
.tool-grid strong { font-size: var(--s4j-text-lg); font-weight: var(--s4j-font-weight-bold); }
.tool-grid span { color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); line-height: 1.55; }
.tool-detail { margin: -24px -26px -32px; min-height: calc(100dvh - 72px); }
.tool-detail__bar {
  min-height: 62px;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 10px 24px;
  border-bottom: 1px solid var(--s4j-border);
  background: var(--s4j-surface-header);
  backdrop-filter: blur(10px);
}
.tool-detail__bar button {
  min-height: 38px;
  padding: 0 14px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-control);
  background: var(--s4j-surface-card);
  color: inherit;
  font-size: var(--s4j-text-base);
  font-weight: var(--s4j-font-weight-medium);
  cursor: pointer;
  transition: border-color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.tool-detail__bar button:hover, .tool-detail__bar button:focus-visible { border-color: var(--s4j-accent-border); outline: none; background: var(--s4j-accent-bg); }
.tool-detail__bar div { min-width: 0; display: grid; gap: 2px; }
.tool-detail__bar strong { font-size: var(--s4j-text-md); }
.tool-detail__bar span { overflow: hidden; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); text-overflow: ellipsis; white-space: nowrap; }
.system-boundary {
  margin: 24px;
  padding: 20px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-panel);
  background: var(--s4j-surface-card);
  box-shadow: var(--s4j-shadow-card);
}
.system-boundary h2 { margin: 0 0 8px; font-size: var(--s4j-text-lg); }
</style>
