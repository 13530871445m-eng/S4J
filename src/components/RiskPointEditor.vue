<script setup>
import { computed, ref, watch } from 'vue'
import { STANDARD_RISK_LEVELS, calculateRiskPoint } from '@/stores/standardRiskMatrix'

const props = defineProps({
  modelValue: Boolean,
  editData: Object
})

const emit = defineEmits(['update:modelValue', 'save'])

const isEdit = computed(() => !!props.editData)
const showAdvanced = ref(false)

const RISK_POINT_TYPES = ['设备设施', '作业活动', '场所区域']
const OPERATION_CATEGORIES = ['常规作业', '特殊作业', '检维修作业', '变更作业']
const INITIAL_RISK_LEVELS = Object.values(STANDARD_RISK_LEVELS).map((item) => ({
  level: item.level,
  label: item.label,
  controlLevel: item.controlLevel,
  color: item.color
}))

const createEmptyForm = () => ({
  name: '',
  measures: '',
  responsible: '',
  riskPointType: '',
  workshop: '',
  operationCategory: '',
  engineeringMeasure: '',
  managementMeasure: '',
  trainingMeasure: '',
  protectionMeasure: '',
  emergencyMeasure: '',
  workshopResponsible: '',
  teamResponsible: '',
  level: '',
  label: '',
  controlLevel: '',
  color: ''
})

const form = ref(createEmptyForm())
const nameError = ref('')

watch(() => props.editData, (newVal) => {
  form.value = {
    ...createEmptyForm(),
    ...(newVal || {})
  }
  nameError.value = ''
}, { immediate: true })

watch(() => form.value.name, (val) => {
  if (nameError.value && val.trim()) nameError.value = ''
})

const preview = computed(() => calculateRiskPoint(form.value))

const threatChainText = computed(() => {
  const threats = preview.value?.bowtieLeft?.threats || []
  if (threats.length === 0) return '未匹配到可靠的 AcciMap 威胁链路'
  return threats.map((item) => item.label).join(' -> ')
})

function buildCombinedMeasures() {
  const parts = []
  if (form.value.engineeringMeasure.trim()) parts.push(`工程技术：${form.value.engineeringMeasure.trim()}`)
  if (form.value.managementMeasure.trim()) parts.push(`管理：${form.value.managementMeasure.trim()}`)
  if (form.value.trainingMeasure.trim()) parts.push(`培训：${form.value.trainingMeasure.trim()}`)
  if (form.value.protectionMeasure.trim()) parts.push(`个体防护：${form.value.protectionMeasure.trim()}`)
  if (form.value.emergencyMeasure.trim()) parts.push(`应急处置：${form.value.emergencyMeasure.trim()}`)
  if (parts.length === 0 && form.value.measures.trim()) {
    return form.value.measures.trim()
  }
  return parts.join('；')
}

function buildCombinedResponsible() {
  const parts = []
  if (form.value.workshopResponsible.trim()) parts.push(`车间：${form.value.workshopResponsible.trim()}`)
  if (form.value.teamResponsible.trim()) parts.push(`班组：${form.value.teamResponsible.trim()}`)
  if (parts.length === 0 && form.value.responsible.trim()) {
    return form.value.responsible.trim()
  }
  return parts.join('；')
}

function handleSave() {
  if (!form.value.name.trim()) {
    nameError.value = '请输入风险点名称'
    return
  }
  nameError.value = ''

  const combinedMeasures = buildCombinedMeasures()
  const combinedResponsible = buildCombinedResponsible()
  const selectedLevel = INITIAL_RISK_LEVELS.find((item) => item.level === form.value.level) || {
    level: preview.value?.autoCalculatedLevel || preview.value?.residualRiskLevel || '',
    label: preview.value?.autoCalculatedLabel || preview.value?.residualRiskLabel || '',
    controlLevel: preview.value?.autoCalculatedControlLevel || preview.value?.residualRiskControlLevel || '',
    color: preview.value?.autoCalculatedColor || preview.value?.residualRiskColor || ''
  }
  const calculated = calculateRiskPoint({
    ...form.value,
    name: form.value.name.trim(),
    workshop: form.value.workshop.trim(),
    engineeringMeasure: form.value.engineeringMeasure.trim(),
    managementMeasure: form.value.managementMeasure.trim(),
    trainingMeasure: form.value.trainingMeasure.trim(),
    protectionMeasure: form.value.protectionMeasure.trim(),
    emergencyMeasure: form.value.emergencyMeasure.trim(),
    workshopResponsible: form.value.workshopResponsible.trim(),
    teamResponsible: form.value.teamResponsible.trim(),
    level: selectedLevel.level,
    label: selectedLevel.label,
    controlLevel: selectedLevel.controlLevel,
    color: selectedLevel.color,
    measures: combinedMeasures,
    responsible: combinedResponsible
  })

  emit('save', {
    ...(props.editData || {}),
    ...calculated,
    name: form.value.name.trim(),
    measures: combinedMeasures,
    responsible: combinedResponsible,
    riskPointType: form.value.riskPointType,
    workshop: form.value.workshop.trim(),
    operationCategory: form.value.operationCategory,
    engineeringMeasure: form.value.engineeringMeasure.trim(),
    managementMeasure: form.value.managementMeasure.trim(),
    trainingMeasure: form.value.trainingMeasure.trim(),
    protectionMeasure: form.value.protectionMeasure.trim(),
    emergencyMeasure: form.value.emergencyMeasure.trim(),
    workshopResponsible: form.value.workshopResponsible.trim(),
    teamResponsible: form.value.teamResponsible.trim()
  })
  emit('update:modelValue', false)
}

function handleCancel() {
  emit('update:modelValue', false)
}

function formatPercent(value) {
  if (value == null || Number.isNaN(Number(value))) return '--'
  return `${(Number(value) * 100).toFixed(1)}%`
}
</script>

<template>
  <div v-if="modelValue" class="risk-point-editor-overlay" @click="handleCancel">
    <div class="risk-point-editor" @click.stop>
      <div class="editor-header">
        <h3>{{ isEdit ? '编辑风险点' : '新增风险点' }}</h3>
        <button class="close-btn" @click="handleCancel">×</button>
      </div>

      <div class="editor-body">
        <div class="form-group">
          <label>风险点名称<span class="required">*</span></label>
          <input v-model="form.name" type="text" placeholder="如：反应釜升温作业" :class="{ 'input-error': nameError }" aria-describedby="risk-point-name-error" />
          <p v-if="nameError" id="risk-point-name-error" class="field-error" role="alert">{{ nameError }}</p>
        </div>

        <div class="form-row two-col">
          <div class="form-group">
            <label>风险点类型</label>
            <select v-model="form.riskPointType">
              <option value="">请选择</option>
              <option v-for="item in RISK_POINT_TYPES" :key="item" :value="item">{{ item }}</option>
            </select>
          </div>
          <div class="form-group">
            <label>作业活动分类</label>
            <select v-model="form.operationCategory">
              <option value="">请选择</option>
              <option v-for="item in OPERATION_CATEGORIES" :key="item" :value="item">{{ item }}</option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label>风险等级覆盖（可选）</label>
          <select v-model="form.level">
            <option value="">自动使用 AcciMap-BN 分级</option>
            <option
              v-for="item in INITIAL_RISK_LEVELS"
              :key="item.level"
              :value="item.level"
            >
              {{ item.level }} / {{ item.label }} / {{ item.controlLevel }}
            </option>
          </select>
          <div class="field-hint">
            当前自动结果：{{ preview.autoCalculatedLevel || preview.residualRiskLevel }} / {{ preview.autoCalculatedLabel || preview.residualRiskLabel }}
          </div>
        </div>

        <div class="form-group">
          <label>所在车间</label>
          <input v-model="form.workshop" type="text" placeholder="如：一车间" />
        </div>

        <div class="preview-panel">
          <div class="preview-header">
            <span>蝴蝶结左侧预览</span>
            <span class="preview-badge" :style="{ background: preview.residualRiskColor }">
              {{ preview.residualRiskLevel }} {{ preview.residualRiskLabel }}
            </span>
          </div>
          <div class="preview-metrics">
            <div class="metric-card">
              <span class="metric-label">初始风险</span>
              <span class="metric-value">{{ preview.initialRiskValue }}</span>
            </div>
            <div class="metric-card">
              <span class="metric-label">屏障失效概率</span>
              <span class="metric-value">{{ formatPercent(preview.barrierFailureProbability) }}</span>
            </div>
            <div class="metric-card">
              <span class="metric-label">残余风险</span>
              <span class="metric-value">{{ preview.residualRiskValue }}</span>
            </div>
            <div class="metric-card">
              <span class="metric-label">穿透概率</span>
              <span class="metric-value">{{ formatPercent(preview.penetrationProbability) }}</span>
            </div>
          </div>
          <div class="preview-section">
            <div class="section-title">顶事件</div>
            <div class="preview-text">{{ preview.bowtieLeft.topEvent }}</div>
          </div>
          <div class="preview-section">
            <div class="section-title">威胁链</div>
            <div class="preview-text">{{ threatChainText }}</div>
          </div>
          <div class="preview-section">
            <div class="section-title">预防屏障</div>
            <div v-if="preview.bowtieLeft.preventiveBarriers.length > 0" class="barrier-list">
              <div
                v-for="barrier in preview.bowtieLeft.preventiveBarriers"
                :key="barrier.id"
                class="barrier-item"
              >
                <span class="barrier-type">{{ barrier.type }}</span>
                <span class="barrier-text">{{ barrier.label }}</span>
                <span class="barrier-health">健康度 {{ formatPercent(barrier.healthScore) }}</span>
              </div>
            </div>
            <div v-else class="preview-text">尚未形成预防屏障，残余风险将回退为初始风险。</div>
          </div>
        </div>

        <div class="advanced-toggle">
          <button type="button" class="btn-advanced" @click="showAdvanced = !showAdvanced">
            {{ showAdvanced ? '收起详细字段' : '展开详细字段' }}
          </button>
        </div>

        <div v-if="showAdvanced" class="advanced-section">
          <div class="form-group">
            <label>工程技术措施</label>
            <textarea v-model="form.engineeringMeasure" rows="2" placeholder="填写工程隔离、联锁、自动化控制等预防屏障"></textarea>
          </div>

          <div class="form-group">
            <label>管理措施</label>
            <textarea v-model="form.managementMeasure" rows="2" placeholder="填写制度、审批、点检、变更管理等措施"></textarea>
          </div>

          <div class="form-group">
            <label>培训措施</label>
            <textarea v-model="form.trainingMeasure" rows="2" placeholder="填写持证、演练、专项培训等措施"></textarea>
          </div>

          <div class="form-group">
            <label>综合措施（兜底）</label>
            <textarea v-model="form.measures" rows="2" placeholder="当上面三类措施都未填写时，可用作通用预防屏障"></textarea>
          </div>

          <div class="form-group">
            <label>个体防护措施</label>
            <textarea v-model="form.protectionMeasure" rows="2" placeholder="保留字段，本期不参与左侧残余风险计算"></textarea>
          </div>

          <div class="form-group">
            <label>应急处置措施</label>
            <textarea v-model="form.emergencyMeasure" rows="2" placeholder="保留字段，本期不参与左侧残余风险计算"></textarea>
          </div>

          <div class="form-row two-col">
            <div class="form-group">
              <label>车间责任人</label>
              <input v-model="form.workshopResponsible" type="text" placeholder="如：车间主任" />
            </div>
            <div class="form-group">
              <label>班组责任人</label>
              <input v-model="form.teamResponsible" type="text" placeholder="如：班组长" />
            </div>
          </div>

          <div class="form-group">
            <label>责任人汇总（兼容字段）</label>
            <input v-model="form.responsible" type="text" placeholder="如已有存量字段可保留，保存时会自动与责任人信息合并" />
          </div>
        </div>
      </div>

      <div class="editor-footer">
        <button class="btn-cancel" @click="handleCancel">取消</button>
        <button class="btn-save" @click="handleSave">保存</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.risk-point-editor-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: var(--z-index-modal);
}

.risk-point-editor {
  width: min(720px, calc(100vw - 32px));
  max-height: 92vh;
  overflow-y: auto;
  background: #ffffff;
  color: #111827;
  border-radius: 12px;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.35);
  border: 1px solid #d1d5db;
}

.editor-header,
.editor-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 20px;
}

.editor-header {
  border-bottom: 1px solid var(--s4j-border);
}

.editor-footer {
  justify-content: flex-end;
  border-top: 1px solid var(--s4j-border);
}

.editor-header h3 {
  margin: 0;
  font-size: 18px;
  color: var(--s4j-text-primary);
}

.close-btn {
  border: none;
  background: none;
  font-size: 24px;
  line-height: 1;
  color: var(--s4j-text-muted);
  cursor: pointer;
}

.close-btn:hover {
  color: var(--s4j-text-primary);
}

.editor-body {
  padding: 20px;
}

.form-group {
  margin-bottom: 16px;
}

.form-group label {
  display: block;
  margin-bottom: 6px;
  font-size: 14px;
  font-weight: 600;
  color: var(--s4j-text-secondary);
}

.required {
  color: var(--risk-extreme);
}

.field-error {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--risk-extreme);
}

.form-group input.input-error {
  border-color: var(--risk-extreme);
}

.form-group input,
.form-group select,
.form-group textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 10px 12px;
  border: 1px solid var(--s4j-border);
  border-radius: 8px;
  font-size: 14px;
  background: var(--s4j-surface-overlay);
  color: var(--s4j-text-primary);
}

.form-group input:focus,
.form-group select:focus,
.form-group textarea:focus {
  outline: none;
  border-color: var(--s4j-accent);
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.15);
}

.form-row.two-col {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.preview-panel {
  margin-bottom: 16px;
  padding: 16px;
  border-radius: 12px;
  background: linear-gradient(180deg, rgba(248,250,252,0.04) 0%, rgba(238,242,255,0.04) 100%);
  border: 1px solid rgba(59,130,246,0.2);
}

.preview-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  font-weight: 700;
  color: var(--s4j-accent-hover);
}

.preview-badge {
  padding: 4px 10px;
  border-radius: 999px;
  color: white;
  font-size: 12px;
  font-weight: 700;
}

.preview-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}

.metric-card {
  padding: 12px;
  border-radius: 10px;
  background: var(--s4j-surface-overlay);
  text-align: center;
}

.metric-label {
  display: block;
  margin-bottom: 4px;
  font-size: 12px;
  color: var(--s4j-text-muted);
}

.metric-value {
  display: block;
  font-size: 18px;
  font-weight: 700;
  color: var(--s4j-text-primary);
}

.preview-section + .preview-section {
  margin-top: 12px;
}

.section-title {
  margin-bottom: 6px;
  font-size: 13px;
  font-weight: 700;
  color: var(--s4j-text-secondary);
}

.preview-text {
  font-size: 14px;
  line-height: 1.6;
  color: var(--s4j-text-primary);
  word-break: break-word;
}

.barrier-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.barrier-item {
  display: grid;
  grid-template-columns: auto 1fr auto;
  gap: 8px;
  align-items: center;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--s4j-surface-overlay);
}

.barrier-type {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(59, 130, 246, 0.15);
  color: #93c5fd;
  font-size: 12px;
  font-weight: 700;
  text-transform: capitalize;
}

.barrier-text {
  font-size: 14px;
  color: var(--s4j-text-primary);
}

.barrier-health {
  font-size: 12px;
  color: var(--s4j-text-muted);
  white-space: nowrap;
}

.advanced-toggle {
  margin-bottom: 16px;
  text-align: center;
}

.btn-advanced,
.btn-cancel,
.btn-save {
  border-radius: 8px;
  cursor: pointer;
  font-size: 14px;
}

.btn-advanced {
  padding: 8px 16px;
  border: 1px solid var(--s4j-accent);
  background: transparent;
  color: var(--s4j-accent);
}

.btn-advanced:hover {
  background: rgba(59, 130, 246, 0.12);
}

.advanced-section {
  padding-top: 16px;
  border-top: 1px dashed var(--s4j-border);
}

.btn-cancel {
  padding: 9px 18px;
  border: 1px solid var(--s4j-border);
  background: transparent;
  color: var(--s4j-text-secondary);
}

.btn-cancel:hover {
  background: var(--s4j-surface-overlay);
}

.btn-save {
  padding: 9px 18px;
  border: none;
  background: var(--s4j-accent);
  color: white;
}

.btn-save:hover {
  background: var(--s4j-accent-hover);
}

.risk-point-editor .editor-header,
.risk-point-editor .editor-footer {
  background: #ffffff;
  border-color: #e5e7eb;
}

.risk-point-editor .editor-header h3,
.risk-point-editor .metric-value,
.risk-point-editor .preview-text,
.risk-point-editor .barrier-text {
  color: #111827;
}

.risk-point-editor .close-btn,
.risk-point-editor .metric-label,
.risk-point-editor .barrier-health {
  color: #64748b;
}

.risk-point-editor .close-btn:hover {
  color: #111827;
}

.risk-point-editor .form-group label,
.risk-point-editor .preview-section-title {
  color: #374151;
}

.risk-point-editor .form-group input,
.risk-point-editor .form-group select,
.risk-point-editor .form-group textarea {
  border-color: #cbd5e1;
  background: #ffffff;
  color: #111827;
}

.risk-point-editor .form-group input:focus,
.risk-point-editor .form-group select:focus,
.risk-point-editor .form-group textarea:focus {
  border-color: #2563eb;
}

.risk-point-editor .preview-panel {
  background: #f8fafc;
  border-color: #bfdbfe;
}

.risk-point-editor .preview-header {
  color: #1d4ed8;
}

.risk-point-editor .metric-card {
  background: #ffffff;
  border: 1px solid #e5e7eb;
}

.risk-point-editor .barrier-item {
  background: #f8fafc;
}

.risk-point-editor .barrier-type {
  background: #dbeafe;
  color: #1d4ed8;
}

.risk-point-editor .advanced-section {
  border-top-color: #cbd5e1;
}

.risk-point-editor .btn-cancel {
  border-color: #cbd5e1;
  background: #ffffff;
  color: #334155;
}

.risk-point-editor .btn-cancel:hover {
  background: #f1f5f9;
}

@media (max-width: 720px) {
  .risk-point-editor-overlay {
    padding: 12px;
  }

  .risk-point-editor {
    width: 100%;
    max-height: calc(100vh - 24px);
  }

  .form-row.two-col,
  .preview-metrics {
    grid-template-columns: 1fr;
  }

  .barrier-item {
    grid-template-columns: 1fr;
  }
}
</style>
