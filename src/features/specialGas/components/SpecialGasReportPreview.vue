<script setup>
import { computed, ref, watch } from 'vue'

const props = defineProps({
  run: { type: Object, default: null },
  compareRun: { type: Object, default: null },
  relatedCases: { type: Array, default: () => [] }
})
const emit = defineEmits(['update:sections'])

const sections = ref({
  scenario: true,
  consequence: true,
  interlock: true,
  fmea: true,
  hazop: true,
  lopa: true,
  compare: true,
  evidence: true
})

watch(sections, (value) => {
  emit('update:sections', Object.entries(value).filter(([, enabled]) => enabled).map(([key]) => key))
}, { immediate: true, deep: true })

const result = computed(() => props.run?.result || {})
const compare = computed(() => props.compareRun?.result || null)

function peak(series) {
  return Math.max(0, ...(series || [0]))
}
</script>

<template>
  <section class="report-preview" aria-labelledby="report-preview-title">
    <h3 id="report-preview-title">报告预览</h3>
    <div class="section-toggles">
      <label v-for="(enabled, key) in sections" :key="key" :for="`section-${key}`">
        <input :id="`section-${key}`" v-model="sections[key]" type="checkbox" />
        {{ { scenario: '场景', consequence: '后果', interlock: '联锁', fmea: 'FMEA', hazop: 'HAZOP', lopa: 'LOPA', compare: '对照差', evidence: '证据' }[key] }}
      </label>
    </div>
    <p class="candidate-note">待原件核验（candidate）：当前来源尚未完成人工签字，不得作为正式发布依据。</p>
    <table v-if="sections.scenario">
      <caption>场景输入</caption>
      <tbody>
        <tr><th>运行</th><td>{{ run?.id || '—' }}</td></tr>
        <tr><th>状态</th><td>{{ run?.status === 'complete' ? '已完成' : (run?.status || '—') }}</td></tr>
      </tbody>
    </table>
    <table v-if="sections.consequence">
      <caption>泄漏与浓度</caption>
      <tbody>
        <tr><th>质量流率</th><td>{{ result.release?.massFlowKgS ?? '—' }} kg/s</td></tr>
        <tr><th>房间峰值</th><td>{{ peak(result.concentration?.roomPpm) }} ppm</td></tr>
      </tbody>
    </table>
    <table v-if="sections.interlock">
      <caption>联锁时间线</caption>
      <thead><tr><th>事件</th><th>时间</th></tr></thead>
      <tbody>
        <tr v-for="event in result.interlock?.events || []" :key="`${event.kind}-${event.timeSeconds}`"><td>{{ event.kind }}</td><td>{{ event.timeSeconds }} s</td></tr>
      </tbody>
    </table>
    <table v-if="sections.fmea">
      <caption>FMEA</caption>
      <thead><tr><th>部件</th><th>失效模式</th><th>排序分值</th></tr></thead>
      <tbody>
        <tr v-for="row in result.fmea?.rows || []" :key="row.id"><td>{{ row.component }}</td><td>{{ row.failureMode }}</td><td>{{ row.rankingScore }}</td></tr>
      </tbody>
    </table>
    <table v-if="sections.hazop">
      <caption>HAZOP</caption>
      <thead><tr><th>偏差</th><th>后果</th></tr></thead>
      <tbody>
        <tr v-for="row in result.hazop?.deviations || []" :key="row.id"><td>{{ row.deviation }}</td><td>{{ (row.consequences || []).join('、') }}</td></tr>
      </tbody>
    </table>
    <table v-if="sections.lopa">
      <caption>LOPA</caption>
      <tbody>
        <tr><th>状态</th><td>{{ result.lopa?.status === 'invalid-independence' ? '独立性无效' : (result.lopa?.status || '—') }}</td></tr>
        <tr><th>缓解后频率</th><td>{{ result.lopa?.mitigatedFrequencyPerYear ?? '不可定量' }}</td></tr>
      </tbody>
    </table>
    <table v-if="sections.compare">
      <caption>工况 A 与对照工况 B</caption>
      <tbody>
        <tr><th>A 房间峰值</th><td>{{ peak(result.concentration?.roomPpm) }} ppm</td></tr>
        <tr><th>B 房间峰值</th><td>{{ compare ? peak(compare.concentration?.roomPpm) : '无对照工况' }}</td></tr>
      </tbody>
    </table>
    <table v-if="sections.evidence">
      <caption>关联案例</caption>
      <tbody>
        <tr v-for="item in relatedCases" :key="item.accidentId"><td>{{ item.title || item.accidentId }}</td></tr>
        <tr v-if="!relatedCases.length"><td>暂无相似历史事故。</td></tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.report-preview { display: grid; gap: 12px; }
.section-toggles { display: flex; flex-wrap: wrap; gap: 8px 12px; }
label { display: inline-flex; gap: 6px; align-items: center; font-size: 16px; }
input { font-size: 16px; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 1px solid var(--s4j-border); padding: 8px; text-align: left; font-size: var(--s4j-text-md); }
.candidate-note { color: var(--risk-medium); }
</style>
