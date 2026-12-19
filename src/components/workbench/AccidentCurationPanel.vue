<script setup>
import { computed, reactive, ref, toRef, watch } from 'vue'
import { SECONDARY_CAUSES } from '@shared/config/accimapLevels.js'
import { useDialogA11y } from '@/composables/useDialogA11y.js'
import { notifyError, notifySuccess } from '@/services/notify.js'
import {
  downloadInvestigationReport,
  fetchAccidentDetail,
  saveAccidentFiveWhy,
  saveAccidentMeasure,
  saveAccidentSession,
  updateAccident
} from '@/services/backendApi.js'
import S4jFormField from '@/components/ui/S4jFormField.vue'
import S4jButton from '@/components/ui/S4jButton.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  accidentId: { type: [String, Number], default: '' },
  canEdit: { type: Boolean, default: false },
  canExport: { type: Boolean, default: false }
})
const emit = defineEmits(['close', 'saved'])
const panelRef = ref(null)

useDialogA11y({
  openRef: toRef(props, 'open'),
  containerRef: panelRef,
  onClose: () => emit('close'),
  initialFocusSelector: '[aria-label="关闭档案补全"]'
})

const loading = ref(false)
const saving = ref(false)
const error = ref('')
const detail = ref(null)
const form = reactive({
  事故名称: '',
  事故类型: '',
  直接原因: '',
  间接原因: '',
  工艺设备: '',
  化工工艺: '',
  工程技术措施: '',
  管理措施: '',
  accimapCauses: []
})
const measureForm = reactive({
  measureType: '工程技术',
  content: '',
  responsible: '',
  verifyMethod: '',
  status: '待办'
})
const fiveWhy = ref([
  { question: '为什么发生？', answer: '' },
  { question: '为什么会出现该原因？', answer: '' },
  { question: '为什么屏障没有挡住？', answer: '' },
  { question: '为什么管理没有发现？', answer: '' },
  { question: '为什么系统允许其发生？', answer: '' }
])
const sessionForm = reactive({ method: 'AcciMap', hypothesis: '', conclusion: '' })

const measures = computed(() => detail.value?.measures || [])
const sessions = computed(() => detail.value?.sessions || [])

function fillForm(item = {}) {
  form.事故名称 = item['事故名称'] || ''
  form.事故类型 = item['事故类型'] || ''
  form.直接原因 = item['直接原因'] || ''
  form.间接原因 = item['间接原因'] || ''
  form.工艺设备 = item['工艺设备'] || ''
  form.化工工艺 = item['化工工艺'] || ''
  form.工程技术措施 = item['工程技术措施'] || ''
  form.管理措施 = item['管理措施'] || ''
  form.accimapCauses = Array.isArray(item.accimapCauses) ? [...item.accimapCauses] : []
}

async function load() {
  if (!props.accidentId) return
  loading.value = true
  error.value = ''
  try {
    detail.value = await fetchAccidentDetail(props.accidentId)
    fillForm(detail.value.item || {})
    const steps = detail.value.fiveWhy?.steps || []
    fiveWhy.value = fiveWhy.value.map((step, index) => ({
      question: steps[index]?.question || step.question,
      answer: steps[index]?.answer || ''
    }))
  } catch (cause) {
    error.value = cause?.message || '事故档案加载失败'
  } finally {
    loading.value = false
  }
}

function toggleCause(num) {
  if (!props.canEdit) return
  const next = new Set(form.accimapCauses.map(Number))
  if (next.has(num)) next.delete(num)
  else next.add(num)
  form.accimapCauses = [...next].sort((a, b) => a - b)
}

async function saveArchive() {
  if (!props.canEdit) return
  saving.value = true
  try {
    await updateAccident(props.accidentId, { ...form })
    await saveAccidentFiveWhy(props.accidentId, fiveWhy.value)
    notifySuccess('事故档案已保存')
    emit('saved')
    await load()
  } catch (cause) {
    notifyError(cause?.message || '事故档案保存失败')
  } finally {
    saving.value = false
  }
}

async function addMeasure() {
  if (!props.canEdit) return
  try {
    await saveAccidentMeasure(props.accidentId, { ...measureForm })
    measureForm.content = ''
    notifySuccess('整改措施已保存')
    await load()
  } catch (cause) {
    notifyError(cause?.message || '整改措施保存失败')
  }
}

async function addSession() {
  if (!props.canEdit) return
  try {
    await saveAccidentSession(props.accidentId, { ...sessionForm })
    sessionForm.hypothesis = ''
    sessionForm.conclusion = ''
    notifySuccess('分析会话已保存')
    await load()
  } catch (cause) {
    notifyError(cause?.message || '分析会话保存失败')
  }
}

async function exportInvestigation(format = 'docx') {
  if (!props.canExport) return
  try {
    const blob = await downloadInvestigationReport(props.accidentId, format)
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `S4J_事故调查分析报告_${props.accidentId}.${format}`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    notifySuccess(format === 'pdf' ? '调查报告 PDF 已开始下载' : '调查报告 DOCX 已开始下载')
  } catch (cause) {
    notifyError(cause?.message || '调查报告导出失败')
  }
}

watch(() => [props.open, props.accidentId], ([open]) => {
  if (open) load()
}, { immediate: true })
</script>

<template>
  <div v-if="open" class="curation-overlay" @click.self="emit('close')">
    <section ref="panelRef" class="curation-panel" role="dialog" aria-modal="true" aria-labelledby="curation-title">
      <header>
        <div>
          <span>档案闭环</span>
          <h2 id="curation-title">事故 {{ accidentId }} 补全与整改</h2>
        </div>
        <button type="button" aria-label="关闭档案补全" @click="emit('close')">×</button>
      </header>
      <p v-if="loading">正在加载事故档案…</p>
      <p v-else-if="error" role="alert">{{ error }}</p>
      <div v-else class="curation-body">
        <S4jFormField label="事故名称"><input v-model="form.事故名称" :disabled="!canEdit" /></S4jFormField>
        <S4jFormField label="事故类型"><input v-model="form.事故类型" :disabled="!canEdit" /></S4jFormField>
        <S4jFormField label="直接原因"><textarea v-model="form.直接原因" rows="2" :disabled="!canEdit" /></S4jFormField>
        <S4jFormField label="间接原因"><textarea v-model="form.间接原因" rows="2" :disabled="!canEdit" /></S4jFormField>
        <S4jFormField label="工艺设备"><input v-model="form.工艺设备" :disabled="!canEdit" /></S4jFormField>
        <S4jFormField label="化工工艺"><input v-model="form.化工工艺" :disabled="!canEdit" /></S4jFormField>
        <S4jFormField label="工程技术措施"><textarea v-model="form.工程技术措施" rows="2" :disabled="!canEdit" /></S4jFormField>
        <S4jFormField label="管理措施"><textarea v-model="form.管理措施" rows="2" :disabled="!canEdit" /></S4jFormField>

        <fieldset>
          <legend>AcciMap 预标注编码</legend>
          <label v-for="cause in SECONDARY_CAUSES" :key="cause.num" class="cause-option">
            <input type="checkbox" :checked="form.accimapCauses.map(Number).includes(cause.num)" :disabled="!canEdit" @change="toggleCause(cause.num)" />
            <span>{{ cause.num }}. {{ cause.label }}</span>
          </label>
        </fieldset>

        <section>
          <h3>5-Why</h3>
          <S4jFormField v-for="(step, index) in fiveWhy" :key="index" :label="step.question">
            <input v-model="step.answer" :disabled="!canEdit" />
          </S4jFormField>
        </section>

        <section>
          <h3>整改措施</h3>
          <ul v-if="measures.length">
            <li v-for="item in measures" :key="item.id">{{ item.measureType }} · {{ item.status }} · {{ item.content }}</li>
          </ul>
          <p v-else>尚未建立整改措施。</p>
          <div v-if="canEdit" class="inline-form">
            <select v-model="measureForm.measureType">
              <option>工程技术</option><option>管理</option><option>培训</option><option>个体防护</option><option>应急</option>
            </select>
            <input v-model="measureForm.content" placeholder="措施内容" />
            <input v-model="measureForm.responsible" placeholder="责任人" />
            <input v-model="measureForm.verifyMethod" placeholder="验证方式" />
            <select v-model="measureForm.status">
              <option>待办</option><option>整改中</option><option>已验证</option><option>已闭环</option>
            </select>
            <S4jButton size="sm" @click="addMeasure">添加措施</S4jButton>
          </div>
        </section>

        <section>
          <h3>分析会话</h3>
          <ul v-if="sessions.length">
            <li v-for="item in sessions" :key="item.id">{{ item.method }} · {{ item.conclusion || item.hypothesis || '已记录' }}</li>
          </ul>
          <p v-else>尚未保存分析会话。</p>
          <div v-if="canEdit" class="inline-form">
            <input v-model="sessionForm.method" placeholder="方法" />
            <input v-model="sessionForm.hypothesis" placeholder="假设" />
            <input v-model="sessionForm.conclusion" placeholder="结论" />
            <S4jButton size="sm" @click="addSession">保存会话</S4jButton>
          </div>
        </section>
      </div>
      <footer>
        <S4jButton v-if="canExport" size="sm" @click="exportInvestigation('docx')">导出 DOCX</S4jButton>
        <S4jButton v-if="canExport" size="sm" @click="exportInvestigation('pdf')">导出 PDF</S4jButton>
        <S4jButton v-if="canEdit" size="sm" variant="primary" :disabled="saving" @click="saveArchive">{{ saving ? '保存中…' : '保存档案' }}</S4jButton>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.curation-overlay { position: fixed; inset: 0; z-index: var(--z-index-modal); background: var(--s4j-scrim); display: grid; place-items: center; padding: 24px; }
.curation-panel { width: min(760px, 100%); max-height: 90vh; overflow: auto; background: var(--s4j-surface); border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); padding: 18px; color: var(--s4j-text-primary); }
.curation-panel header, .curation-panel footer { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.curation-panel h2, .curation-panel h3 { margin: 0 0 8px; }
.curation-body { display: grid; gap: 12px; margin: 16px 0; }
.cause-option { display: flex; gap: 8px; align-items: center; font-size: var(--s4j-text-sm); }
.inline-form { display: grid; gap: 8px; }
fieldset { border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); padding: 10px; display: grid; gap: 6px; max-height: 220px; overflow: auto; }
</style>
