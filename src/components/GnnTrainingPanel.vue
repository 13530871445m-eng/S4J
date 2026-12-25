<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useGnnAdminStore } from '@/stores/gnnAdmin.js'
import { notifyCaught, notifyError, notifySuccess, notifyWarning } from '@/services/notify.js'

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

const store = useGnnAdminStore()
const starting = ref(false)
const syntheticCount = ref(100)
const sourceDir = ref('')
let pollTimer = null

const dependencyStatus = computed(() => store.dependencyStatus)
const runs = computed(() => store.runs || [])
const hasRunningJob = computed(() => runs.value.some((item) => item.status === 'running'))

function formatRunStatus(status) {
  const statusMap = {
    running: '训练中',
    completed: '已完成',
    failed: '失败',
    blocked: '已阻塞',
    unknown: '未知'
  }
  return statusMap[status] || status || statusMap.unknown
}

function close() {
  stopPolling()
  emit('update:modelValue', false)
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

async function refreshData() {
  try {
    await store.load()
  } catch (error) {
    notifyError(error.message || '刷新 GNN 状态失败')
  }
}

async function loadRunDetail(runId) {
  if (!runId) return
  try {
    await store.loadRun(runId)
    notifySuccess(`已刷新任务 ${runId} 详情`)
  } catch (error) {
    notifyError(error.message || '获取任务详情失败')
  }
}

async function startTraining() {
  starting.value = true
  try {
    const result = await store.start({
      sourceDir: sourceDir.value.trim(),
      syntheticCount: Number(syntheticCount.value || 0)
    })

    if (result?.status === 'blocked') notifyWarning(result?.message || '训练请求已阻塞')
    else notifySuccess(result?.message || '训练请求已提交')

  } catch (error) {
    notifyError(error.message || '启动 GNN 训练失败')
  } finally {
    starting.value = false
  }
}

function startPolling() {
  stopPolling()
  pollTimer = setInterval(() => {
    store.loadRuns().catch((error) => notifyCaught(error, '刷新训练任务失败', { dedupeMs: 15000, key: 'gnn-load-runs' }))
  }, 5000)
}

watch(
  () => props.modelValue || props.inline,
  async (visible) => {
    if (visible) {
      await refreshData()
      startPolling()
    } else {
      stopPolling()
    }
  },
  { immediate: true }
)

watch(hasRunningJob, (running) => {
  if (running && (props.modelValue || props.inline)) {
    startPolling()
  } else if (!running) {
    stopPolling()
  }
})

onBeforeUnmount(() => {
  stopPolling()
})
</script>

<template>
  <div v-if="modelValue || inline" :class="inline ? 'panel-inline' : 'panel-overlay'" @click.self="!inline && close()">
    <div class="panel-card">
      <div class="panel-header">
        <span>GNN 研究对照管理</span>
        <button v-if="!inline" class="close-btn" @click="close">×</button>
      </div>

      <div class="panel-body">
        <div class="toolbar-row">
          <button class="ghost-btn" @click="refreshData" :disabled="store.loading || starting">刷新</button>
          <button class="primary-btn" @click="startTraining" :disabled="store.loading || starting">
            {{ starting ? '启动中...' : '开始训练' }}
          </button>
        </div>

        <div class="field-grid">
          <label class="field-label">
            源码目录
            <input v-model="sourceDir" class="field-input" type="text" placeholder="留空使用后端默认目录" />
          </label>

          <label class="field-label">
            合成样本数
            <input v-model.number="syntheticCount" class="field-input" type="number" min="0" step="1" />
          </label>
        </div>

        <div class="section">
          <div class="section-title">依赖检查</div>
          <div v-if="dependencyStatus" class="status-card">
            <div class="status-line"><strong>Python：</strong> {{ dependencyStatus.pythonExecutable || '未检测到' }}</div>
            <div class="status-line"><strong>目录：</strong> {{ dependencyStatus.sourceDir || sourceDir }}</div>
            <div class="status-line">
              <strong>缺失依赖：</strong>
              {{ dependencyStatus.missing?.length ? dependencyStatus.missing.join(', ') : '无' }}
            </div>
            <div class="status-line">
              <strong>在线推理：</strong>
              {{ dependencyStatus.inference?.available ? '已检测到本机训练模型，结果仍属研究状态' : '未部署。相似检索保持 AcciMap 原因重叠。' }}
            </div>
            <div v-if="dependencyStatus.inference?.missing?.length" class="status-line">
              <strong>推理缺口：</strong> {{ dependencyStatus.inference.missing.join(', ') }}
            </div>
          </div>
          <div v-else class="status-card">暂未获取依赖信息。</div>
        </div>

        <div class="section">
          <div class="section-title">训练记录</div>
          <div v-if="runs.length === 0" class="status-card">暂无训练记录。</div>

                    <div
                      v-for="run in runs"
                      :key="run.runId"
                      class="run-card"
                      role="button"
                      tabindex="0"
                      style="cursor: pointer;"
                      @click="loadRunDetail(run.runId)"
                      @keydown.enter.prevent="loadRunDetail(run.runId)"
                      @keydown.space.prevent="loadRunDetail(run.runId)"
                    >
            <div class="run-header">
              <span class="run-id">{{ run.runId }}</span>
              <span class="run-badge" :class="`status-${run.status || 'unknown'}`">{{ formatRunStatus(run.status) }}</span>
            </div>
            <div class="run-line"><strong>开始时间：</strong> {{ run.startedAt || '无' }}</div>
            <div class="run-line" v-if="run.finishedAt"><strong>结束时间：</strong> {{ run.finishedAt }}</div>
            <div class="run-line"><strong>消息：</strong> {{ run.message || '-' }}</div>
            <div class="run-line" v-if="run.result?.topNodes?.length">
              <strong>关键节点：</strong>
              {{ run.result.topNodes.slice(0, 5).map((item) => `C${item.node}:${item.score}`).join(', ') }}
            </div>
            <div class="run-line" v-if="run.result?.mae != null || run.result?.rmse != null">
              <strong>指标：</strong>
              MAE {{ run.result?.mae ?? '-' }}, RMSE {{ run.result?.rmse ?? '-' }}
            </div>
            <!-- v1.2（A6+A7）：分离真实/混合指标 + 小样本警告 -->
            <div class="run-line run-line--real" v-if="run.result?.realValMae != null || run.result?.realValRmse != null">
              <strong>真实图验证集（竞赛引用）：</strong>
              MAE {{ run.result?.realValMae ?? '-' }}, RMSE {{ run.result?.realValRmse ?? '-' }}
            </div>
            <div class="run-line run-line--muted" v-if="run.result?.mixedMae != null || run.result?.mixedRmse != null">
              <strong>混合数据集（仅参考）：</strong>
              MAE {{ run.result?.mixedMae ?? '-' }}, RMSE {{ run.result?.mixedRmse ?? '-' }}
            </div>
            <div class="run-line run-line--warning" v-if="run.result?.warningDetail">
              <strong>小样本警告：</strong>
              {{ run.result.warningDetail }}
            </div>
            <div class="run-line" v-if="run.dependencyStatus?.missing?.length">
              <strong>阻塞原因：</strong>
              {{ run.dependencyStatus.missing.join(', ') }}
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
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
  width: min(760px, calc(100vw - 32px));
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
  max-width: 1040px;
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
  background: linear-gradient(135deg, var(--s4j-accent), var(--risk-low));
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

.toolbar-row {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-bottom: 16px;
}

.field-grid {
  display: grid;
  grid-template-columns: 1.8fr 0.8fr;
  gap: 12px;
  margin-bottom: 18px;
}

.field-label {
  display: flex;
  flex-direction: column;
  gap: 8px;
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

.section {
  margin-top: 18px;
}

.section-title {
  margin-bottom: 10px;
  font-size:var(--s4j-text-md);
  font-weight: 700;
  color: var(--s4j-surface-muted);
}

.status-card,
.run-card {
  padding: 14px;
  border-radius: var(--s4j-radius-panel);
  border: 1px solid var(--s4j-text-soft);
  background: var(--s4j-text-primary);
}

.run-card + .run-card {
  margin-top: 10px;
}

.run-card:hover {
  background: var(--s4j-text-soft);
  border-color: var(--s4j-text-secondary);
}

.run-header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}

.run-id {
  font-weight: 700;
  color: var(--s4j-surface-muted);
}

.run-badge {
  padding: 3px 10px;
  border-radius: 999px;
  font-size:var(--s4j-text-sm);
  font-weight: 700;
}

.status-running {
  color: var(--s4j-info);
  background: var(--s4j-text-soft);
}

.status-completed {
  color: var(--risk-low);
  background: var(--risk-low);
}

.status-failed,
.status-blocked {
  color: var(--risk-extreme);
  background: var(--risk-high);
}

.run-line,
.status-line {
  font-size:var(--s4j-text-base);
  line-height: 1.6;
  color: var(--s4j-text-secondary);
}

/* v1.2（A6+A7）：真实/混合/小样本三档视觉区分 */
.run-line--real {
  color: var(--risk-low);
  font-weight: 500;
}

.run-line--muted {
  color: var(--s4j-text-muted);
}

.run-line--warning {
  color: var(--risk-medium);
  background: var(--risk-medium);
  padding: 6px 10px;
  border-radius: var(--s4j-radius-control);
  margin-top: 4px;
}

.validation-card {
  background: linear-gradient(180deg, var(--s4j-text-primary) 0%, var(--s4j-text-primary) 100%);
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
  background: linear-gradient(135deg, var(--s4j-accent), var(--risk-low));
}

@media (max-width: 720px) {
  .field-grid {
    grid-template-columns: 1fr;
  }
}
</style>
