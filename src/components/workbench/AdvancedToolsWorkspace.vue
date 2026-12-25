<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useAccount } from '@/stores/account'

const props = defineProps({
  initialTool: { type: String, default: '' },
  section: { type: String, default: 'all' }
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

const RESEARCH_MODE_KEY = 's4j.workbench.researchMode'

function hasExperimentalQuery() {
  if (typeof window === 'undefined') return false
  try {
    return new URLSearchParams(window.location.search).get('experimental') === '1'
  } catch {
    return false
  }
}

function readResearchMode() {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(RESEARCH_MODE_KEY) === 'true'
  } catch {
    return false
  }
}

const account = useAccount()
const activeTool = ref('')
const researchMode = ref(readResearchMode())
const experimentalFromUrl = computed(() => hasExperimentalQuery())
const showExperimentalTools = computed(() => experimentalFromUrl.value || researchMode.value)

function toggleResearchMode(enabled) {
  researchMode.value = Boolean(enabled)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RESEARCH_MODE_KEY, String(researchMode.value))
    } catch {
      /* 浏览器禁用存储时仅保持当前会话状态。 */
    }
  }
}

const allToolGroups = computed(() => [
  {
    key: 'review',
    title: '专家复核与验证',
    items: [
      account.hasPermission('validation.annotate') && { key: 'special-gas-validation', title: '特气专业复核', description: '复核特气双轮盲标结果，不显示未复核的算法答案。', status: '盲标对照' },
      account.hasPermission('validation.annotate') && { key: 'validation-review', title: '事故验证复核', description: '对照事故原文和两轮盲标结果，保存不可修改的人工裁决。', status: '人工裁决' },
      account.hasPermission('workbench.read') && { key: 'gold-cases', title: '金标案例复核', description: '对照原文查看来源链接、待复核草稿和空白字段，确认后才回写运行库。', status: '人工复核' },
      account.hasPermission('workbench.read') && { key: 'source-backed', title: '原文补档复核', description: '对照官方摘要查看金标队列以外的补档草稿，确认后才回写运行库。', status: '原文复核' },
      account.hasPermission('workbench.read') && { key: 'curation', title: '档案补全队列', description: '按四层覆盖、间接原因和 GB 6441 其他筛选待补全事故，并可显式回写正式快照。', status: '人工补全' },
      account.hasPermission('validation.read') && { key: 'validation', title: '算法与来源', description: '查看模型版本、发布状态和可核验来源。', status: '只读核验' },
      props.section === 'all' && account.hasPermission('data.import') && { key: 'risk-points', title: '风险点与 Bow-tie', description: '维护风险点、威胁和预防屏障。', status: '管控清单' }
    ].filter(Boolean)
  },
  {
    key: 'admin',
    title: '系统与数据管理',
    items: [
      account.hasPermission('data.import') && { key: 'data', title: '数据导入', description: '按需加载 Excel 解析与兼容数据迁移。', status: '打开后加载' },
      account.hasPermission('model.manage') && { key: 'ai', title: 'AI 配置', description: '维护兼容接口配置与本地模型接入，不影响核心证据链。', status: '接口配置' },
      account.hasPermission('users.manage') && { key: 'users', title: '用户管理', description: '维护本机账号、角色、状态与会话。', status: '账号与会话' },
      account.hasPermission('system.manage') && { key: 'system', title: '系统设置与运行边界', description: '查看离线运行边界、遥测回放契约及研究对照模式开关。', status: '运行边界' }
    ].filter(Boolean)
  },
  {
    key: 'experimental',
    title: '研究对照插件（默认隐藏）',
    items: [
      showExperimentalTools.value && account.hasPermission('model.manage') && { key: 'gnn', title: 'GNN 管理', description: '可选研究对照插件：查看训练依赖与本地研究模型状态，无本机模型时相似检索保持原因重叠。', status: '研究对照' }
    ].filter(Boolean)
  }
].filter((group) => group.items.length))

const toolGroups = computed(() => {
  if (props.section === 'review') {
    return allToolGroups.value.filter((group) => group.key === 'review')
  }
  if (props.section === 'system') {
    return allToolGroups.value.filter((group) => group.key === 'admin' || group.key === 'experimental')
  }
  return allToolGroups.value
})

const sectionMeta = computed(() => {
  if (props.section === 'review') {
    return {
      eyebrow: '专家复核 · 双盲验证',
      title: '专家复核与验证',
      description: '统一承接特气专业盲标复核、历史事故原文补档与算法可追溯来源核验。',
      backLabel: '← 返回专家复核与验证'
    }
  }
  if (props.section === 'system') {
    return {
      eyebrow: '系统运维 · 按需加载',
      title: '系统与数据管理',
      description: '管理事故数据导入、AI 接口、本机账号及离线运行边界；重型依赖仅在打开对应面板后按需加载。',
      backLabel: '← 返回系统与数据管理'
    }
  }
  return {
    eyebrow: '按需加载',
    title: '平台工具与管理',
    description: '重型依赖只在明确打开工具后加载，不进入默认工作台首屏。',
    backLabel: '← 返回高级工具'
  }
})

const tools = computed(() => allToolGroups.value.flatMap((group) => group.items))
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
  activeTool.value = tool || ''
}, { immediate: true })

watch(() => props.section, () => {
  if (!props.initialTool) activeTool.value = ''
})
</script>

<template>
  <section class="advanced-tools-workspace" aria-labelledby="advanced-tools-title">
    <template v-if="!activeTool">
      <header>
        <span>{{ sectionMeta.eyebrow }}</span>
        <h2 id="advanced-tools-title">{{ sectionMeta.title }}</h2>
        <p>{{ sectionMeta.description }}</p>
      </header>
      <section v-for="group in toolGroups" :key="group.key" class="tool-group">
        <h3>{{ group.title }}</h3>
        <div class="tool-grid">
          <button v-for="tool in group.items" :key="tool.key" type="button" class="tool-card" :data-tool-key="tool.key" @click="activeTool = tool.key">
            <strong>{{ tool.title }}</strong>
            <span>{{ tool.description }}</span>
            <small>{{ tool.status }}</small>
          </button>
        </div>
      </section>
    </template>

    <section v-else class="tool-detail" :aria-label="activeToolMetadata?.title || '工具详情'">
      <header class="tool-detail__bar">
        <button type="button" data-action="close-tool" @click="closeTool">{{ sectionMeta.backLabel }}</button>
        <div><strong>{{ activeToolMetadata?.title }}</strong><span>{{ activeToolMetadata?.description }}</span></div>
      </header>
      <article v-if="activeTool === 'system'" class="system-boundary">
        <h2>离线运行边界与研究对照设置</h2>
        <p>当前默认以半导体电子特气离线诊断为主工作台。手写工业协议（OPC UA / Modbus / MQTT）实时连接已冻结停用，遥测输入统一收敛为只读仿真与本地 JSON/CSV 文件回放契约，不会把仿真或未核验回放写成现场观测。</p>
        <div class="research-toggle-box">
          <label class="research-toggle">
            <input
              type="checkbox"
              data-action="toggle-research-mode"
              :checked="researchMode"
              @change="toggleResearchMode($event.target.checked)"
            />
            <span>开启研究对照模式（显示 GNN 研究对照插件入口）</span>
          </label>
          <p class="research-toggle-hint">
            GNN 仅作为可选研究对照插件保留，不进入默认发布与主导航。{{ experimentalFromUrl ? '当前地址已携带 ?experimental=1 参数，实验入口已临时启用。' : '开启后返回“系统与数据管理”即可看到 GNN 管理卡片。' }}
          </p>
        </div>
      </article>
      <component
        :is="activeComponent"
        v-else-if="activeComponent"
        :model-value="true"
        inline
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
.research-toggle-box {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--s4j-border);
  display: grid;
  gap: 8px;
}
.research-toggle {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-size: var(--s4j-text-md);
  font-weight: var(--s4j-font-weight-medium);
  color: var(--s4j-text-primary);
  cursor: pointer;
}
.research-toggle input { width: 18px; height: 18px; cursor: pointer; }
.research-toggle-hint { font-size: var(--s4j-text-sm) !important; color: var(--s4j-text-secondary); }
</style>
