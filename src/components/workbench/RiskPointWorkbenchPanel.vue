<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { createRiskPoint, deleteRiskPoint, fetchRiskPoints, updateRiskPoint } from '@/services/backendApi.js'
import { calculateRiskPoint } from '@/stores/standardRiskMatrix.js'
import { notifyError, notifySuccess } from '@/services/notify.js'
import S4jButton from '@/components/ui/S4jButton.vue'
import S4jFormField from '@/components/ui/S4jFormField.vue'
import S4jEmptyState from '@/components/ui/S4jEmptyState.vue'

defineProps({
  modelValue: { type: Boolean, default: false },
  inline: { type: Boolean, default: false },
  canDelete: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue'])
const items = ref([])
const error = ref('')
const editingId = ref('')
const exporting = ref(false)
const form = reactive({
  id: '',
  name: '',
  threat: '',
  engineeringMeasure: '',
  managementMeasure: '',
  trainingMeasure: '',
  consequence: ''
})

const decoratedItems = computed(() => items.value.map((item) => calculateRiskPoint(item)))

function resetForm() {
  editingId.value = ''
  form.id = ''
  form.name = ''
  form.threat = ''
  form.engineeringMeasure = ''
  form.managementMeasure = ''
  form.trainingMeasure = ''
  form.consequence = ''
}

function firstThreat(item) {
  return item?.bowtieLeft?.threats?.[0]?.label || item?.threat || ''
}

function startEdit(item) {
  editingId.value = item.id
  form.id = item.id
  form.name = item.name || ''
  form.threat = firstThreat(item)
  form.engineeringMeasure = item.engineeringMeasure || ''
  form.managementMeasure = item.managementMeasure || ''
  form.trainingMeasure = item.trainingMeasure || ''
  form.consequence = item.consequence || ''
}

function buildPayload() {
  const draft = {
    id: form.id,
    name: form.name,
    threat: form.threat,
    engineeringMeasure: form.engineeringMeasure,
    managementMeasure: form.managementMeasure,
    trainingMeasure: form.trainingMeasure,
    consequence: form.consequence,
    bowtieLeft: {
      threats: form.threat ? [{ label: form.threat }] : [],
      threatSource: form.threat ? 'manual' : 'unmatched'
    }
  }
  return calculateRiskPoint(draft)
}

async function load() {
  error.value = ''
  try {
    const result = await fetchRiskPoints()
    items.value = result.items || []
  } catch (cause) {
    error.value = cause?.message || '风险点加载失败'
  }
}

async function save() {
  if (!form.id || !form.name) {
    notifyError('风险点 ID 和名称不能为空')
    return
  }
  try {
    const payload = buildPayload()
    if (editingId.value) await updateRiskPoint(editingId.value, payload)
    else await createRiskPoint(payload)
    notifySuccess(editingId.value ? '风险点已更新' : '风险点已保存')
    resetForm()
    await load()
  } catch (cause) {
    notifyError(cause?.message || '风险点保存失败')
  }
}

async function remove(id) {
  try {
    await deleteRiskPoint(id)
    if (editingId.value === id) resetForm()
    notifySuccess('风险点已删除')
    await load()
  } catch (cause) {
    notifyError(cause?.message || '风险点删除失败')
  }
}

async function exportReport() {
  if (!decoratedItems.value.length) {
    notifyError('还没有可导出的风险点')
    return
  }
  exporting.value = true
  try {
    const { downloadRiskControlReport } = await import('@/services/riskControlReport.js')
    await downloadRiskControlReport(decoratedItems.value)
    notifySuccess('风险管控清单已导出')
  } catch (cause) {
    notifyError(cause?.message || '风险管控清单导出失败')
  } finally {
    exporting.value = false
  }
}

onMounted(load)
</script>

<template>
  <div v-if="modelValue || inline" :class="inline ? 'tool-inline' : 'tool-overlay'" @click.self="!inline && emit('update:modelValue', false)">
    <section class="tool-dialog" aria-labelledby="risk-point-title">
      <header>
        <div><span>风险台账与整改</span><h2 id="risk-point-title">风险点与 Bow-tie 左侧</h2></div>
        <button v-if="!inline" type="button" aria-label="关闭风险点编辑" @click="emit('update:modelValue', false)">×</button>
      </header>
      <p>在此维护风险点、威胁和预防屏障。残余风险按 Bow-tie 左侧模型即时计算，结果用于管控清单，不替代现场 Bow-tie 工作坊。</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <S4jEmptyState v-else-if="!decoratedItems.length" title="还没有风险点" description="先新增一条风险点，再补充威胁和屏障。" />
      <ul v-else>
        <li v-for="item in decoratedItems" :key="item.id">
          <div>
            <strong>{{ item.name }}</strong>
            <span>{{ item.id }} · 残余风险 {{ item.residualRiskLevel || item.level || '待计算' }} {{ item.residualRiskValue ?? '—' }}</span>
          </div>
          <div class="row-actions">
            <S4jButton size="sm" @click="startEdit(item)">编辑</S4jButton>
            <S4jButton v-if="canDelete" size="sm" @click="remove(item.id)">删除</S4jButton>
          </div>
        </li>
      </ul>
      <S4jFormField label="风险点 ID"><input v-model="form.id" :disabled="Boolean(editingId)" /></S4jFormField>
      <S4jFormField label="名称"><input v-model="form.name" /></S4jFormField>
      <S4jFormField label="威胁"><input v-model="form.threat" /></S4jFormField>
      <S4jFormField label="工程技术措施"><input v-model="form.engineeringMeasure" /></S4jFormField>
      <S4jFormField label="管理措施"><input v-model="form.managementMeasure" /></S4jFormField>
      <S4jFormField label="培训教育措施"><input v-model="form.trainingMeasure" /></S4jFormField>
      <S4jFormField label="后果"><input v-model="form.consequence" /></S4jFormField>
      <div class="form-actions">
        <S4jButton variant="primary" @click="save">{{ editingId ? '更新风险点' : '保存风险点' }}</S4jButton>
        <S4jButton v-if="editingId" size="sm" @click="resetForm">取消编辑</S4jButton>
        <S4jButton size="sm" :disabled="exporting || !decoratedItems.length" @click="exportReport">导出管控清单</S4jButton>
      </div>
    </section>
  </div>
</template>

<style scoped>
.tool-overlay { position: fixed; inset: 0; z-index: var(--z-index-system-panel); background: var(--s4j-scrim); display: grid; place-items: center; padding: 24px; }
.tool-inline { width: 100%; padding: 20px 24px 28px; }
.tool-dialog { width: min(720px, 100%); max-height: 86vh; overflow: auto; display: grid; gap: 10px; background: var(--s4j-surface); border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); padding: 18px; }
.tool-inline .tool-dialog { width: 100%; max-width: 1120px; max-height: none; overflow: visible; margin: 0 auto; box-shadow: var(--s4j-shadow-card); }
.tool-dialog header, .tool-dialog li, .form-actions, .row-actions { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.tool-dialog ul { list-style: none; padding: 0; display: grid; gap: 8px; }
.tool-dialog li span { display: block; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.form-actions { justify-content: flex-start; flex-wrap: wrap; }
</style>
