<script setup>
import { computed, onMounted, onUnmounted, reactive, watch } from 'vue'
import { STATUS_LABELS, displayLabel } from '@/config/workbenchDisplayText.js'

const props = defineProps({
  cases: { type: Array, default: () => [] },
  packet: { type: Object, default: () => ({}) },
  saving: { type: Boolean, default: false },
  immutable: { type: Boolean, default: false }
})
const emit = defineEmits(['open-case', 'submit'])

const form = reactive({
  scenarioUsability: '',
  failureModes: '',
  hazopDeviation: '',
  barrierIndependence: '',
  lopaQuantifiability: '',
  fmeaDecision: 'accept',
  fmeaNote: '',
  hazopDecision: 'accept',
  hazopNote: '',
  lopaDecision: 'accept',
  lopaNote: '',
  evidenceRefs: '',
  certainty: '',
  uncertaintyReasons: '',
  rationale: ''
})

function listText(value) { return Array.isArray(value) ? value.join(', ') : String(value || '') }
function structuredNote(value) {
  if (Array.isArray(value)) return value.map((item) => item.note || item.failureMode || item.deviation || item.text || '').filter(Boolean).join('；')
  if (value && typeof value === 'object') return value.note || value.failureMode || value.deviation || ''
  return String(value || '')
}
function statusText(value) { return displayLabel(STATUS_LABELS, value, '待处理') }
function fieldText(value) {
  if (Array.isArray(value)) return value.map((item) => (typeof item === 'object' ? (item.label || item.failureMode || item.deviation || item.id || '') : item)).filter(Boolean).join('、') || '—'
  if (value && typeof value === 'object') return value.label || value.note || '已记录'
  return String(value ?? '—')
}
function syncDecision(packet) {
  const decision = packet?.userDecision || {}
  Object.assign(form, {
    scenarioUsability: String(decision.scenarioUsability || ''),
    failureModes: listText(decision.failureModes),
    hazopDeviation: listText(decision.hazopDeviation),
    barrierIndependence: String(decision.barrierIndependence || ''),
    lopaQuantifiability: String(decision.lopaQuantifiability || ''),
    fmeaDecision: decision.fmea?.[0]?.decision || 'accept',
    fmeaNote: structuredNote(decision.fmea),
    hazopDecision: decision.hazop?.[0]?.decision || 'accept',
    hazopNote: structuredNote(decision.hazop),
    lopaDecision: decision.lopa?.[0]?.decision || 'accept',
    lopaNote: structuredNote(decision.lopa),
    evidenceRefs: listText(decision.evidenceRefs),
    certainty: String(decision.certainty || ''),
    uncertaintyReasons: listText(decision.uncertaintyReasons),
    rationale: String(decision.rationale || '')
  })
}
watch(() => props.packet, syncDecision, { immediate: true, deep: true })

const isImmutable = computed(() => props.immutable || props.packet?.reviewStatus === 'reviewed')
const reviewedCount = computed(() => props.cases.filter((item) => item.reviewed || item.reviewStatus === 'reviewed').length)
const packetView = computed(() => props.packet || {})
const currentIndex = computed(() => props.cases.findIndex((item) => item.caseId === packetView.value.caseId))
const ready = computed(() => Boolean(
  packetView.value.caseId
  && form.scenarioUsability.trim()
  && form.failureModes.trim()
  && form.hazopDeviation.trim()
  && form.barrierIndependence.trim()
  && form.lopaQuantifiability.trim()
  && form.fmeaNote.trim()
  && form.hazopNote.trim()
  && form.lopaNote.trim()
  && form.evidenceRefs.trim()
  && form.certainty.trim()
  && form.uncertaintyReasons.trim()
  && form.rationale.trim()
))

function splitList(value) { return String(value || '').split(/[\n,]/).map((item) => item.trim()).filter(Boolean) }
function adoptDifference(diff, side) {
  const value = side === 'b' ? diff.roundB : diff.roundA
  if (diff.field === 'failureModes') form.failureModes = listText(value)
  if (diff.field === 'hazopDeviation') form.hazopDeviation = listText(value)
  if (diff.field === 'scenarioUsability') form.scenarioUsability = String(value || '')
  if (diff.field === 'rationale') form.rationale = String(value || '')
}
function moveCase(offset) {
  if (!props.cases.length) return
  const index = currentIndex.value < 0 ? (offset >= 0 ? -1 : 0) : currentIndex.value
  const next = Math.max(0, Math.min(props.cases.length - 1, index + offset))
  emit('open-case', props.cases[next].caseId)
}
function onKey(event) {
  if (event.key === 'ArrowRight') moveCase(1)
  if (event.key === 'ArrowLeft') moveCase(-1)
}
onMounted(() => window.addEventListener('keydown', onKey))
onUnmounted(() => window.removeEventListener('keydown', onKey))

function submit() {
  if (!ready.value || isImmutable.value) return
  emit('submit', {
    scenarioUsability: form.scenarioUsability.trim(),
    failureModes: splitList(form.failureModes),
    hazopDeviation: splitList(form.hazopDeviation),
    barrierIndependence: form.barrierIndependence.trim(),
    lopaQuantifiability: form.lopaQuantifiability.trim(),
    fmea: [{ decision: form.fmeaDecision, note: form.fmeaNote.trim() }],
    hazop: [{ decision: form.hazopDecision, note: form.hazopNote.trim() }],
    lopa: [{ decision: form.lopaDecision, note: form.lopaNote.trim() }],
    evidenceRefs: splitList(form.evidenceRefs),
    certainty: form.certainty.trim(),
    uncertaintyReasons: splitList(form.uncertaintyReasons),
    rationale: form.rationale.trim()
  })
}
</script>

<template>
  <section class="validation-review" aria-labelledby="validation-review-title" tabindex="0">
    <h1 id="validation-review-title">特气专业复核</h1>
    <p>复核人员只能依据当前案例和可见来源提交不可变决定。已复核 {{ reviewedCount }}/{{ cases.length || 24 }}。</p>
    <nav v-if="cases.length" class="case-list" aria-label="验证案例列表">
      <button v-for="item in cases" :key="item.caseId" :data-case-id="item.caseId" type="button" :aria-pressed="item.caseId === packetView.caseId" @click="emit('open-case', item.caseId)">
        {{ item.caseId }} · {{ item.materialId || '未指定物质' }}
      </button>
    </nav>
    <p v-if="isImmutable" class="immutable-note">该案例已有复核决定，决定不可变更。</p>
    <dl>
      <div><dt>案例</dt><dd>{{ packetView.caseId || '请选择案例' }}</dd></div>
      <div><dt>物质</dt><dd>{{ packetView.materialId || '—' }}</dd></div>
      <div><dt>场景</dt><dd>{{ packetView.scenario?.scenarioType || '—' }}</dd></div>
      <div><dt>来源</dt><dd>{{ packetView.source?.label || packetView.source || '冻结案例与可见来源' }}</dd></div>
      <div><dt>复核状态</dt><dd>{{ statusText(packetView.reviewStatus) }}</dd></div>
    </dl>
    <div class="round-grid">
      <article>
        <h2>第一轮盲标</h2>
        <p>场景可用性：{{ fieldText(packetView.roundA?.scenarioUsability) }}</p>
        <p>失效模式：{{ fieldText(packetView.roundA?.failureModes) }}</p>
        <p>HAZOP 偏差：{{ fieldText(packetView.roundA?.hazopDeviation) }}</p>
      </article>
      <article>
        <h2>第二轮盲标</h2>
        <p>场景可用性：{{ fieldText(packetView.roundB?.scenarioUsability) }}</p>
        <p>失效模式：{{ fieldText(packetView.roundB?.failureModes) }}</p>
        <p>HAZOP 偏差：{{ fieldText(packetView.roundB?.hazopDeviation) }}</p>
      </article>
    </div>
    <ul v-if="packetView.differences?.length" class="diff-list">
      <li v-for="diff in packetView.differences" :key="diff.field">
        <strong>{{ diff.field }}</strong>
        <button type="button" :disabled="isImmutable || saving" @click="adoptDifference(diff, 'a')">采用第一轮</button>
        <button type="button" :disabled="isImmutable || saving" @click="adoptDifference(diff, 'b')">采用第二轮</button>
      </li>
    </ul>
    <form @submit.prevent="submit">
      <label for="review-usability">场景可用性</label>
      <select id="review-usability" v-model="form.scenarioUsability" name="scenarioUsability" :disabled="isImmutable || saving"><option value="">请选择</option><option value="usable">可用</option><option value="unclear">信息不足</option><option value="unusable">不可用</option></select>
      <label for="review-failure-modes">失效模式（逗号分隔）</label><input id="review-failure-modes" v-model="form.failureModes" name="failureModes" type="text" :disabled="isImmutable || saving" />
      <label for="review-hazop-deviation">HAZOP 偏差（逗号分隔）</label><input id="review-hazop-deviation" v-model="form.hazopDeviation" name="hazopDeviation" type="text" :disabled="isImmutable || saving" />
      <label for="review-barrier-independence">屏障独立性</label><input id="review-barrier-independence" v-model="form.barrierIndependence" name="barrierIndependence" type="text" :disabled="isImmutable || saving" />
      <label for="review-lopa-quantifiability">LOPA 可量化性</label><input id="review-lopa-quantifiability" v-model="form.lopaQuantifiability" name="lopaQuantifiability" type="text" :disabled="isImmutable || saving" />
      <label for="review-fmea-decision">FMEA 决定</label>
      <select id="review-fmea-decision" v-model="form.fmeaDecision" name="fmeaDecision" :disabled="isImmutable || saving"><option value="accept">接受</option><option value="revise">需修订</option><option value="reject">不接受</option></select>
      <label for="review-fmea">FMEA 说明</label><input id="review-fmea" v-model="form.fmeaNote" name="fmea" type="text" :disabled="isImmutable || saving" />
      <label for="review-hazop-decision">HAZOP 决定</label>
      <select id="review-hazop-decision" v-model="form.hazopDecision" name="hazopDecision" :disabled="isImmutable || saving"><option value="accept">接受</option><option value="revise">需修订</option><option value="reject">不接受</option></select>
      <label for="review-hazop">HAZOP 说明</label><input id="review-hazop" v-model="form.hazopNote" name="hazop" type="text" :disabled="isImmutable || saving" />
      <label for="review-lopa-decision">LOPA 决定</label>
      <select id="review-lopa-decision" v-model="form.lopaDecision" name="lopaDecision" :disabled="isImmutable || saving"><option value="accept">接受</option><option value="revise">需修订</option><option value="reject">不接受</option></select>
      <label for="review-lopa">LOPA 说明</label><input id="review-lopa" v-model="form.lopaNote" name="lopa" type="text" :disabled="isImmutable || saving" />
      <label for="review-evidence">证据引用（逗号分隔）</label><input id="review-evidence" v-model="form.evidenceRefs" name="evidenceRefs" type="text" :disabled="isImmutable || saving" />
      <label for="review-certainty">确定性</label><input id="review-certainty" v-model="form.certainty" name="certainty" type="text" :disabled="isImmutable || saving" />
      <label for="review-uncertainty">不确定性原因（逗号分隔）</label><input id="review-uncertainty" v-model="form.uncertaintyReasons" name="uncertaintyReasons" type="text" :disabled="isImmutable || saving" />
      <label for="review-rationale">复核依据</label><textarea id="review-rationale" v-model="form.rationale" name="rationale" rows="4" :disabled="isImmutable || saving" />
      <button type="submit" :disabled="saving || !ready || isImmutable">{{ isImmutable ? '决定已锁定' : '提交复核' }}</button>
    </form>
  </section>
</template>

<style scoped>
.validation-review { display:grid; gap:14px; max-width:960px; } h1 { margin:0; font-size:var(--s4j-text-3xl); } p { margin:0; color:var(--s4j-text-secondary); font-size:var(--s4j-text-md); } .immutable-note { color:var(--risk-medium); } .case-list { display:flex; flex-wrap:wrap; gap:8px; max-height:150px; overflow:auto; } .case-list button { min-height:40px; padding:6px 10px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); color:var(--s4j-text-primary); background:var(--s4j-surface-overlay); } .case-list button[aria-pressed="true"] { border-color:var(--s4j-accent-hover); color:var(--s4j-accent-soft); } dl { display:grid; gap:8px; } dl div { display:grid; grid-template-columns:80px 1fr; gap:8px; } dt { color:var(--s4j-text-secondary); font-size:var(--s4j-text-base); } dd { margin:0; font-size:var(--s4j-text-md); } form { display:grid; gap:8px; } label { color:var(--s4j-text-secondary); font-size:var(--s4j-text-md); } input,textarea,select { min-height:44px; padding:9px; color:var(--s4j-text-primary); background:var(--s4j-surface-overlay); border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); font-size: 16px; } button[type="submit"] { min-height:44px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); color:var(--s4j-accent-soft); background:color-mix(in srgb, var(--s4j-accent) 15%, transparent); font-size:var(--s4j-text-md); } button:disabled { opacity:.45; cursor:not-allowed; }
.round-grid { display:grid; grid-template-columns:1fr 1fr; gap:12px; } .round-grid article { padding:12px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); } .diff-list { display:grid; gap:8px; margin:0; padding:0; list-style:none; } .diff-list li { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
@media (max-width: 900px) { .round-grid { grid-template-columns:1fr; } }
</style>
