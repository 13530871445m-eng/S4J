<script setup>
import { computed, reactive, watch } from 'vue'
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
  fmea: '',
  hazop: '',
  lopa: '',
  evidenceRefs: '',
  certainty: '',
  uncertaintyReasons: '',
  rationale: ''
})

function listText(value) { return Array.isArray(value) ? value.join(', ') : String(value || '') }
function structuredText(value) { return value && typeof value === 'object' ? JSON.stringify(value) : String(value || '') }
function statusText(value) { return displayLabel(STATUS_LABELS, value, '待处理') }
function syncDecision(packet) {
  const decision = packet?.userDecision || {}
  Object.assign(form, {
    scenarioUsability: String(decision.scenarioUsability || ''),
    failureModes: listText(decision.failureModes),
    hazopDeviation: listText(decision.hazopDeviation),
    barrierIndependence: String(decision.barrierIndependence || ''),
    lopaQuantifiability: String(decision.lopaQuantifiability || ''),
    fmea: structuredText(decision.fmea),
    hazop: structuredText(decision.hazop),
    lopa: structuredText(decision.lopa),
    evidenceRefs: listText(decision.evidenceRefs),
    certainty: String(decision.certainty || ''),
    uncertaintyReasons: listText(decision.uncertaintyReasons),
    rationale: String(decision.rationale || '')
  })
}
watch(() => props.packet, syncDecision, { immediate: true, deep: true })

const isImmutable = computed(() => props.immutable || props.packet?.reviewStatus === 'reviewed')
const ready = computed(() => Boolean(
  props.packet?.caseId
  && form.scenarioUsability.trim()
  && form.failureModes.trim()
  && form.hazopDeviation.trim()
  && form.barrierIndependence.trim()
  && form.lopaQuantifiability.trim()
  && form.fmea.trim()
  && form.hazop.trim()
  && form.lopa.trim()
  && form.evidenceRefs.trim()
  && form.certainty.trim()
  && form.uncertaintyReasons.trim()
  && form.rationale.trim()
))

function splitList(value) { return String(value || '').split(/[\n,]/).map((item) => item.trim()).filter(Boolean) }
function parseStructured(value) {
  const text = String(value || '').trim()
  if (!text) return []
  try { return JSON.parse(text) } catch { return [{ text }] }
}
function submit() {
  if (!ready.value || isImmutable.value) return
  emit('submit', {
    scenarioUsability: form.scenarioUsability.trim(),
    failureModes: splitList(form.failureModes),
    hazopDeviation: splitList(form.hazopDeviation),
    barrierIndependence: form.barrierIndependence.trim(),
    lopaQuantifiability: form.lopaQuantifiability.trim(),
    fmea: parseStructured(form.fmea),
    hazop: parseStructured(form.hazop),
    lopa: parseStructured(form.lopa),
    evidenceRefs: splitList(form.evidenceRefs),
    certainty: form.certainty.trim(),
    uncertaintyReasons: splitList(form.uncertaintyReasons),
    rationale: form.rationale.trim()
  })
}
</script>

<template>
  <section class="validation-review" aria-labelledby="validation-review-title">
    <h1 id="validation-review-title">特气专业复核</h1>
    <p>复核人员只能依据当前案例和可见来源提交不可变决定。</p>
    <nav v-if="cases.length" class="case-list" aria-label="验证案例列表">
      <button v-for="item in cases" :key="item.caseId" :data-case-id="item.caseId" type="button" :aria-pressed="item.caseId === packet.caseId" @click="emit('open-case', item.caseId)">
        {{ item.caseId }} · {{ item.materialId || '未指定物质' }}
      </button>
    </nav>
    <p v-if="isImmutable" class="immutable-note">该案例已有复核决定，决定不可变更。</p>
    <dl>
      <div><dt>案例</dt><dd>{{ packet.caseId || '请选择案例' }}</dd></div>
      <div><dt>物质</dt><dd>{{ packet.materialId || '—' }}</dd></div>
      <div><dt>场景</dt><dd>{{ packet.scenario?.scenarioType || '—' }}</dd></div>
      <div><dt>来源</dt><dd>{{ packet.source?.label || packet.source || '冻结案例与可见来源' }}</dd></div>
      <div><dt>复核状态</dt><dd>{{ statusText(packet.reviewStatus) }}</dd></div>
    </dl>
    <form @submit.prevent="submit">
      <label for="review-usability">场景可用性</label>
      <select id="review-usability" v-model="form.scenarioUsability" name="scenarioUsability" :disabled="isImmutable || saving"><option value="">请选择</option><option value="usable">可用</option><option value="unclear">信息不足</option><option value="unusable">不可用</option></select>
      <label for="review-failure-modes">失效模式（逗号分隔）</label><input id="review-failure-modes" v-model="form.failureModes" name="failureModes" type="text" :disabled="isImmutable || saving" />
      <label for="review-hazop-deviation">HAZOP 偏差（逗号分隔）</label><input id="review-hazop-deviation" v-model="form.hazopDeviation" name="hazopDeviation" type="text" :disabled="isImmutable || saving" />
      <label for="review-barrier-independence">屏障独立性</label><input id="review-barrier-independence" v-model="form.barrierIndependence" name="barrierIndependence" type="text" :disabled="isImmutable || saving" />
      <label for="review-lopa-quantifiability">LOPA 可量化性</label><input id="review-lopa-quantifiability" v-model="form.lopaQuantifiability" name="lopaQuantifiability" type="text" :disabled="isImmutable || saving" />
      <label for="review-fmea">FMEA 决定（JSON 或文字）</label><textarea id="review-fmea" v-model="form.fmea" name="fmea" rows="2" :disabled="isImmutable || saving" />
      <label for="review-hazop">HAZOP 决定（JSON 或文字）</label><textarea id="review-hazop" v-model="form.hazop" name="hazop" rows="2" :disabled="isImmutable || saving" />
      <label for="review-lopa">LOPA 决定（JSON 或文字）</label><textarea id="review-lopa" v-model="form.lopa" name="lopa" rows="2" :disabled="isImmutable || saving" />
      <label for="review-evidence">证据引用（逗号分隔）</label><input id="review-evidence" v-model="form.evidenceRefs" name="evidenceRefs" type="text" :disabled="isImmutable || saving" />
      <label for="review-certainty">确定性</label><input id="review-certainty" v-model="form.certainty" name="certainty" type="text" :disabled="isImmutable || saving" />
      <label for="review-uncertainty">不确定性原因（逗号分隔）</label><input id="review-uncertainty" v-model="form.uncertaintyReasons" name="uncertaintyReasons" type="text" :disabled="isImmutable || saving" />
      <label for="review-rationale">复核依据</label><textarea id="review-rationale" v-model="form.rationale" name="rationale" rows="4" :disabled="isImmutable || saving" />
      <button type="submit" :disabled="saving || !ready || isImmutable">{{ isImmutable ? '决定已锁定' : '提交复核' }}</button>
    </form>
  </section>
</template>

<style scoped>
.validation-review { display:grid; gap:14px; max-width:760px; } h1 { margin:0; font-size:var(--s4j-text-3xl); } p { margin:0; color:var(--s4j-text-secondary); font-size:var(--s4j-text-md); } .immutable-note { color:var(--risk-medium); } .case-list { display:flex; flex-wrap:wrap; gap:8px; max-height:150px; overflow:auto; } .case-list button { min-height:40px; padding:6px 10px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); color:var(--s4j-text-primary); background:var(--s4j-surface-overlay); } .case-list button[aria-pressed="true"] { border-color:var(--s4j-accent-hover); color:var(--s4j-accent-soft); } dl { display:grid; gap:8px; } dl div { display:grid; grid-template-columns:80px 1fr; gap:8px; } dt { color:var(--s4j-text-secondary); font-size:var(--s4j-text-base); } dd { margin:0; font-size:var(--s4j-text-md); } form { display:grid; gap:8px; } label { color:var(--s4j-text-secondary); font-size:var(--s4j-text-md); } input,textarea,select { min-height:44px; padding:9px; color:var(--s4j-text-primary); background:var(--s4j-surface-overlay); border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); font-size: 16px; } button[type="submit"] { min-height:44px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); color:var(--s4j-accent-soft); background:color-mix(in srgb, var(--s4j-accent) 15%, transparent); font-size:var(--s4j-text-md); } button:disabled { opacity:.45; cursor:not-allowed; }
</style>
