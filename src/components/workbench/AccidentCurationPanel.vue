<script setup>
import { computed, reactive, ref, toRef, watch } from 'vue'
import { SECONDARY_CAUSES } from '@shared/config/accimapLevels.js'
import { ACCIDENT_EDITABLE_FIELDS } from '@shared/config/accidentEditableFields.js'
import { countAccimapLayers } from '@shared/services/accimapCoverage.js'
import { useDialogA11y } from '@/composables/useDialogA11y.js'
import { notifyError, notifySuccess } from '@/services/notify.js'
import {
  downloadInvestigationReport,
  fetchAccidentDetail,
  fetchGoldCase,
  saveAccidentFiveWhy,
  saveAccidentMeasure,
  saveAccidentSession,
  updateAccident,
  updateAccidentMeasure
} from '@/services/backendApi.js'
import S4jFormField from '@/components/ui/S4jFormField.vue'
import S4jButton from '@/components/ui/S4jButton.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  accidentId: { type: [String, Number], default: '' },
  canEdit: { type: Boolean, default: false },
  canExport: { type: Boolean, default: false },
  queueIds: { type: Array, default: () => [] },
  queueIndex: { type: Number, default: -1 }
})
const emit = defineEmits(['close', 'saved', 'queue-prev', 'queue-next'])
const panelRef = ref(null)

useDialogA11y({
  openRef: toRef(props, 'open'),
  containerRef: panelRef,
  onClose: () => emit('close'),
  initialFocusSelector: '[aria-label="关闭档案补全"]'
})

const TEXT_FIELDS = ACCIDENT_EDITABLE_FIELDS.filter((field) => field !== 'accimapCauses')
const FIELD_GROUPS = [
  { title: '基本信息', fields: ['事故名称', '事故类型', '事故等级', '时间', '年', '月', '日', '涉事单位', '省份', '行业', '是否为危险化学品', '死亡人数', '受伤人数', '经济损失', '网址'] },
  { title: '场所与工艺', fields: ['所在车间', '所在班组', '工艺设备', '化工工艺', '工艺操作', '单元操作', '运营阶段', '作业活动分类', '风险点编码', '风险点类型'] },
  { title: '原因', fields: ['直接原因', '间接原因'] },
  { title: 'LEC', fields: ['事故发生可能性L', '暴露频率E', '后果严重性C'] },
  { title: '措施文本', fields: ['工程技术措施', '管理措施', '培训教育措施', '个体防护措施', '应急处置措施'] },
  { title: '责任人', fields: ['车间级责任人', '班组级责任人'] }
]
const TEXTAREA_FIELDS = new Set(['直接原因', '间接原因', '工程技术措施', '管理措施', '培训教育措施', '个体防护措施', '应急处置措施'])

const loading = ref(false)
const saving = ref(false)
const error = ref('')
const detail = ref(null)
const goldCaseDraft = ref(null)
const form = reactive(Object.fromEntries([
  ...TEXT_FIELDS.map((field) => [field, '']),
  ['accimapCauses', []]
]))
const sourceHref = computed(() => {
  const url = String(form.网址 || '').trim()
  return /^https?:\/\//i.test(url) ? url : ''
})
const goldSourceHref = computed(() => {
  const url = String(goldCaseDraft.value?.sourceUsed || '').trim()
  return /^https?:\/\//i.test(url) ? url : ''
})
const measureForm = reactive({
  measureType: '工程技术',
  content: '',
  responsible: '',
  verifyMethod: '',
  status: '待办'
})
const measureDrafts = reactive({})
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
const layerCount = computed(() => countAccimapLayers({ accimapCauses: form.accimapCauses }))
const queuePositionLabel = computed(() => {
  if (!props.queueIds.length || props.queueIndex < 0) return ''
  return `补全队列 ${props.queueIndex + 1} / ${props.queueIds.length}`
})
const canQueuePrev = computed(() => props.queueIndex > 0)
const canQueueNext = computed(() => props.queueIndex >= 0 && props.queueIndex < props.queueIds.length - 1)

function fillForm(item = {}) {
  for (const field of TEXT_FIELDS) {
    form[field] = item[field] ?? ''
  }
  form.accimapCauses = Array.isArray(item.accimapCauses) ? [...item.accimapCauses] : []
}

function fillMeasureDrafts(items = []) {
  for (const key of Object.keys(measureDrafts)) delete measureDrafts[key]
  for (const item of items) {
    measureDrafts[item.id] = {
      status: item.status || '待办',
      verifyMethod: item.verifyMethod || '',
      responsible: item.responsible || ''
    }
  }
}

async function load() {
  if (!props.accidentId) return
  loading.value = true
  error.value = ''
  try {
    detail.value = await fetchAccidentDetail(props.accidentId)
    fillForm(detail.value.item || {})
    goldCaseDraft.value = null
    try {
      const goldCase = await fetchGoldCase(props.accidentId)
      goldCaseDraft.value = goldCase?.item || null
    } catch {
      goldCaseDraft.value = null
    }
    fillMeasureDrafts(detail.value.measures || [])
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
    notifySuccess('事故档案已保存。运行库已更新；正式快照需另行执行回写。')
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

async function updateMeasure(item) {
  if (!props.canEdit) return
  const draft = measureDrafts[item.id] || {}
  if (draft.status === '已闭环' && !String(draft.verifyMethod || '').trim()) {
    notifyError('闭环前需要填写验证方式。')
    return
  }
  try {
    await updateAccidentMeasure(props.accidentId, item.id, {
      measureType: item.measureType,
      content: item.content,
      responsible: draft.responsible || item.responsible || '',
      dueDate: item.dueDate || '',
      verifyMethod: draft.verifyMethod || '',
      status: draft.status
    })
    notifySuccess('整改措施状态已更新')
    await load()
  } catch (cause) {
    notifyError(cause?.message || '整改措施状态更新失败')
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
          <p v-if="queuePositionLabel" class="queue-position">{{ queuePositionLabel }}。保存只更新运行库，不会自动填写未核对字段。</p>
        </div>
        <button type="button" aria-label="关闭档案补全" @click="emit('close')">×</button>
      </header>
      <p v-if="loading">正在加载事故档案…</p>
      <p v-else-if="error" role="alert">{{ error }}</p>
      <div v-else class="curation-body">
        <p class="coverage-note">当前 AcciMap 覆盖 {{ layerCount }} 层。四层覆盖按真实层级统计，不按原因编码个数。</p>
        <p v-if="sourceHref" class="source-link">
          <a :href="sourceHref" target="_blank" rel="noopener noreferrer">打开原文</a>
          。只按原文补全空白字段，不要把启发式回填当作依据。
        </p>
        <p v-if="goldSourceHref && goldSourceHref !== sourceHref" class="source-link">
          <a :href="goldSourceHref" target="_blank" rel="noopener noreferrer">打开金标核对原文</a>
        </p>
        <aside v-if="goldCaseDraft" class="gold-draft" aria-label="金标草稿">
          <strong>金标草稿（待人工确认）</strong>
          <p>{{ goldCaseDraft.labels?.notes || goldCaseDraft.blockedReason || '已载入待复核草稿，不会自动填入下方档案。' }}</p>
          <p>直接原因草稿：{{ goldCaseDraft.labels?.['直接原因'] || '（空白）' }}</p>
          <p>仍空白：{{ (goldCaseDraft.emptyFields || []).join('、') || '无' }}</p>
        </aside>
        <section v-for="group in FIELD_GROUPS" :key="group.title">
          <h3>{{ group.title }}</h3>
          <S4jFormField v-for="field in group.fields" :key="field" :label="field">
            <textarea v-if="TEXTAREA_FIELDS.has(field)" v-model="form[field]" rows="2" :disabled="!canEdit" />
            <input v-else v-model="form[field]" :disabled="!canEdit" />
          </S4jFormField>
        </section>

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
          <ul v-if="measures.length" class="measure-list">
            <li v-for="item in measures" :key="item.id">
              <p>{{ item.measureType }} · {{ item.status }} · {{ item.content }}</p>
              <div v-if="canEdit && measureDrafts[item.id]" class="inline-form">
                <select v-model="measureDrafts[item.id].status" :data-measure-status="item.id">
                  <option>待办</option><option>整改中</option><option>已验证</option><option>已闭环</option>
                </select>
                <input v-model="measureDrafts[item.id].responsible" placeholder="责任人" />
                <input v-model="measureDrafts[item.id].verifyMethod" :data-measure-verify="item.id" placeholder="验证方式，闭环必填" />
                <S4jButton size="sm" :data-measure-update="item.id" @click="updateMeasure(item)">更新措施状态</S4jButton>
              </div>
            </li>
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
        <S4jButton v-if="queueIds.length" size="sm" :disabled="!canQueuePrev" @click="emit('queue-prev')">上一条</S4jButton>
        <S4jButton v-if="queueIds.length" size="sm" :disabled="!canQueueNext" @click="emit('queue-next')">下一条</S4jButton>
        <S4jButton v-if="canExport" size="sm" @click="exportInvestigation('docx')">导出 DOCX</S4jButton>
        <S4jButton v-if="canExport" size="sm" @click="exportInvestigation('pdf')">导出 PDF</S4jButton>
        <S4jButton v-if="canEdit" size="sm" variant="primary" :disabled="saving" @click="saveArchive">{{ saving ? '保存中…' : '保存档案' }}</S4jButton>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.curation-overlay { position: fixed; inset: 0; z-index: var(--z-index-modal); background: var(--s4j-scrim); display: grid; place-items: center; padding: 24px; }
.curation-panel { width: min(820px, 100%); max-height: 90vh; overflow: auto; background: var(--s4j-surface); border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); padding: 18px; color: var(--s4j-text-primary); }
.curation-panel header, .curation-panel footer { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.curation-panel h2, .curation-panel h3 { margin: 0 0 8px; }
.curation-body { display: grid; gap: 12px; margin: 16px 0; }
.cause-option { display: flex; gap: 8px; align-items: center; font-size: var(--s4j-text-sm); }
.inline-form { display: grid; gap: 8px; }
.measure-list { list-style: none; padding: 0; display: grid; gap: 10px; }
.coverage-note, .queue-position, .source-link { margin: 0; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.gold-draft { border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); padding: 10px; display: grid; gap: 6px; }
.gold-draft p { margin: 0; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
fieldset { border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); padding: 10px; display: grid; gap: 6px; max-height: 220px; overflow: auto; }
</style>
