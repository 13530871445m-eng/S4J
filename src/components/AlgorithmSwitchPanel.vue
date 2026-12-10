<script setup>
import { ref, onMounted, computed } from 'vue'
import { ALGO_MODE, ALGO_MODE_DEFAULT, setMode, resetMode, saveMode } from '@shared/config/algorithmConfig.js'
import { apiJson } from '@/services/apiClient.js'

const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['update:modelValue'])

const depsStatus = ref(null)

const algorithmGroups = [
  {
    title: '严重度评分',
    key: 'severity',
    v1: { value: 'v1_heuristic', label: 'V1 任意权重' },
    v2: { value: 'v2_ccps', label: 'V2 CCPS Tier' }
  },
  {
    title: '风险分级',
    key: 'riskLevel',
    v1: { value: 'v1_threshold', label: 'V1 阈值 70/40' },
    v2: { value: 'v2_matrix', label: 'V2 5×5 矩阵' }
  },
  {
    title: 'LEC C 值（内部算法·竞赛不可见）',
    key: 'lec',
    v1: { value: 'v1_heuristic', label: 'V1 自定义分层' },
    v2: { value: 'v2_standard', label: 'V2 LEC 严格表' },
    internal: true  // v1.2（A2+U2）：标记为内部算法，竞赛材料生成时不输出 LEC 评级
  },
  {
    title: '预测风险',
    key: 'predictionRisk',
    v1: { value: 'v1_weighted', label: 'V1 0.45/0.4/0.15' },
    v2: { value: 'v2_api581', label: 'V2 API RP 581 工程近似' }
  },
  {
    title: 'BN 融合',
    key: 'bnFusion',
    v1: { value: 'v1_weighted', label: 'V1 0.72/0.28' },
    v2: { value: 'v2_entropy', label: 'V2 熵加权' }
  },
  {
    title: 'BN 推理',
    key: 'bn',
    v1: { value: 'v1_heuristic', label: 'V1 启发式' },
    v2: { value: 'v2_pgmpy', label: 'V2 pgmpy 服务' }
  },
  {
    title: '相似事故',
    key: 'similarity',
    v1: { value: 'v1_jaccard', label: 'V1 Jaccard' },
    v2: { value: 'v2_bm25', label: 'V2 BM25' }
  },
  {
    title: '语义相似',
    key: 'similaritySemantic',
    v1: { value: 'v1_field_weight', label: 'V1 字段权重' },
    v2: { value: 'v2_sbert', label: 'V2 Sentence-BERT' }
  },
  {
    title: '案例画像',
    key: 'cbrPortrait',
    v1: { value: 'v1_field_weight', label: 'V1 0.75/0.25' },
    v2: { value: 'v2_cbr', label: 'V2 Aamodt CBR' }
  },
  {
    title: '缺失层级',
    key: 'missingLevel',
    v1: { value: 'v1_knn_bias', label: 'V1 levelBias' },
    v2: { value: 'v2_knn', label: 'V2 k-NN 软投票' }
  },
  {
    title: '反事实',
    key: 'counterfactual',
    v1: { value: 'v1_weighted', label: 'V1 0.45/0.55' },
    v2: { value: 'v2_scm', label: 'V2 SCM 接口' }
  },
  {
    title: '瀑布链路',
    key: 'cascade',
    v1: { value: 'v1_hardcoded', label: 'V1 硬编码权重' },
    v2: { value: 'v2_transfer', label: 'V2 转移概率' }
  },
  {
    title: '趋势预测',
    key: 'trend',
    v1: { value: 'v1_ols', label: 'V1 简单 OLS' },
    v2: { value: 'v2_arima', label: 'V2 ARIMA' }
  }
]

async function checkDeps() {
  try {
    depsStatus.value = await apiJson('/deps/check')
  } catch (e) {
    depsStatus.value = { status: 'error', output: e.message }
  }
}

function select(group, version) {
  setMode(group.key, version.value)
}

function resetAll() {
  resetMode()
}

const isV2All = computed(() => {
  // v1.2（A2+U2）：lecCompetitionVisibility 是特性开关，非 V1/V2 切换字段，与 abShow 同类过滤
  // v1.2（A11）：similaritySemanticModel 是模型名配置，同样非 V1/V2 切换字段
  return Object.keys(ALGO_MODE_DEFAULT)
    .filter(k => k !== 'abShow' && k !== 'lecCompetitionVisibility' && k !== 'similaritySemanticModel')
    .every(k => ALGO_MODE[k] === ALGO_MODE_DEFAULT[k])
})

onMounted(() => {
  checkDeps()
})

function close() {
  emit('update:modelValue', false)
}
</script>

<template>
  <div v-if="modelValue" class="panel-overlay" @click.self="close">
    <div class="panel-card">
      <div class="panel-header">
        <span>🔧 算法版本切换（V1 ⇄ V2）</span>
        <div>
          <button class="reset-btn" @click="resetAll">重置为 V2 全量</button>
          <button class="close-btn" @click="close">×</button>
        </div>
      </div>

      <div class="panel-body">
        <div class="deps-bar" :class="depsStatus?.status">
          <span v-if="depsStatus?.status === 'ok'">✓ Python 依赖就绪，V2 服务可用</span>
          <span v-else-if="depsStatus?.status === 'missing'">⚠ Python 依赖未装，V2 服务降级为 JavaScript 降级模式</span>
          <span v-else>⏳ 依赖检查中……</span>
          <button class="deps-refresh" @click="checkDeps">↻</button>
        </div>

        <div class="ab-toggle">
          <label>
            <input type="checkbox" :checked="ALGO_MODE.abShow" @change="(e) => { ALGO_MODE.abShow = e.target.checked; saveMode() }" />
            UI 并列显示 V1 + V2 分数（推荐开启）
          </label>
        </div>

        <div class="algo-table">
          <div v-for="group in algorithmGroups" :key="group.key" class="algo-row" :class="{ 'algo-row--internal': group.internal }">
            <div class="algo-title">
              {{ group.title }}
              <span v-if="group.internal" class="internal-badge" title="此算法保留为内部计算，竞赛材料生成时不输出">内部</span>
            </div>
            <div class="algo-options">
              <button
                class="version-btn v1"
                :class="{ active: ALGO_MODE[group.key] === group.v1.value }"
                @click="select(group, group.v1)"
              >
                {{ group.v1.label }}
              </button>
              <button
                class="version-btn v2"
                :class="{ active: ALGO_MODE[group.key] === group.v2.value }"
                @click="select(group, group.v2)"
              >
                {{ group.v2.label }}
              </button>
            </div>
          </div>
        </div>

        <div class="footer-note">
          切换实时生效。V1 旧函数以“旧版兼容函数”后缀保留，可随时回退。
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.panel-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.4);
  z-index: var(--z-index-system-panel);
  display: flex;
  align-items: center;
  justify-content: center;
}
.panel-card {
  background: var(--s4j-surface-elevated);
  border-radius: 16px;
  width: min(720px, 92vw);
  max-height: 88vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.18);
}
.panel-header {
  padding: 16px 20px;
  border-bottom: 1px solid var(--s4j-border);
  font-weight: 700;
  font-size: 16px;
  color: var(--s4j-text-primary);
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.panel-header > div {
  display: flex;
  align-items: center;
  gap: 8px;
}
.close-btn,
.reset-btn {
  border: none;
  background: var(--s4j-surface);
  color: var(--s4j-text-secondary);
  font-size: 16px;
  border-radius: 8px;
  padding: 4px 12px;
  cursor: pointer;
}
.close-btn {
  font-size: 22px;
  padding: 0 12px;
  line-height: 1;
}
.reset-btn {
  font-size: 12px;
  font-weight: 600;
}
.close-btn:hover,
.reset-btn:hover {
  background: var(--s4j-surface-elevated);
}
.panel-body {
  padding: 20px;
  overflow-y: auto;
}
.deps-bar {
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--s4j-surface);
  font-size: 13px;
  color: var(--s4j-text-secondary);
  margin-bottom: 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.deps-bar.ok {
  background: rgba(16, 185, 129, 0.15);
  color: #6ee7b7;
}
.deps-bar.missing {
  background: rgba(245, 158, 11, 0.15);
  color: #fcd34d;
}
.deps-refresh {
  border: none;
  background: transparent;
  font-size: 16px;
  cursor: pointer;
}
.ab-toggle {
  padding: 10px 0 14px;
  border-bottom: 1px dashed var(--s4j-border);
  margin-bottom: 14px;
  font-size: 13px;
  color: var(--s4j-text-secondary);
}
.ab-toggle input {
  margin-right: 6px;
}
.algo-table {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.algo-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-radius: 10px;
  background: var(--s4j-surface);
  border: 1px solid var(--s4j-border);
}
.algo-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--s4j-text-primary);
  flex: 0 0 200px;
  display: flex;
  align-items: center;
  gap: 6px;
}
.algo-row--internal {
  background: rgba(148, 163, 184, 0.08);
}
.internal-badge {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(148, 163, 184, 0.2);
  color: var(--s4j-text-secondary);
  font-size: 10px;
  font-weight: 500;
  cursor: help;
}
.algo-options {
  display: flex;
  gap: 8px;
}
.version-btn {
  border: 1px solid var(--s4j-border);
  background: var(--s4j-surface);
  color: var(--s4j-text-secondary);
  font-size: 12px;
  padding: 5px 10px;
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.15s;
}
.version-btn.v1:hover {
  background: rgba(245, 158, 11, 0.15);
  border-color: #f59e0b;
}
.version-btn.v2:hover {
  background: rgba(16, 185, 129, 0.15);
  border-color: #10b981;
}
.version-btn.v1.active {
  background: #f59e0b;
  color: #fff;
  border-color: #f59e0b;
}
.version-btn.v2.active {
  background: #10b981;
  color: #fff;
  border-color: #10b981;
}
.footer-note {
  margin-top: 16px;
  padding: 10px;
  background: var(--s4j-surface);
  border-radius: 8px;
  font-size: 12px;
  color: var(--s4j-text-muted);
}
.footer-note code {
  background: var(--s4j-surface-elevated);
  padding: 1px 5px;
  border-radius: 4px;
  font-family: monospace;
}
</style>
