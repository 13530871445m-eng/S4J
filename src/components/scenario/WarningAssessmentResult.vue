<script setup>
import { computed } from 'vue'
import CandidateChainList from './CandidateChainList.vue'
import S4jPanel from '@/components/ui/S4jPanel.vue'

const props = defineProps({ result: { type: Object, default: null } })
const emit = defineEmits(['open-accident'])

const statusModel = computed(() => ({
  normal: {
    label: '当前状态正常',
    title: '未检测到需要案例推演的传感器异常',
    description: '当前仿真快照中的已验证测点均处于正常状态。'
  },
  abnormal_insufficient_evidence: {
    label: '异常但证据不足',
    title: '检测到异常，但案例证据不足',
    description: '传感器出现异常，当前案例库对显式潜在事故类型的覆盖不足，不能生成候选后果链。'
  },
  prediction: {
    label: '已生成候选链',
    title: '检测到异常并生成候选后果链',
    description: '候选链来自历史案例证据，只表示需要优先复核的事故演化方向。'
  }
})[props.result?.status] || {
  label: '结果待核查',
  title: '服务已返回结果，但缺少可展示字段',
  description: '请检查算法版本和响应契约，当前不会把原始对象直接展示给用户。'
})

const observedSensorIds = computed(() => props.result?.meta?.observedSensorIds || [])
const candidateChains = computed(() => props.result?.candidateChains || [])
const limitations = computed(() => {
  const explicit = Array.isArray(props.result?.limitations) ? props.result.limitations.filter(Boolean) : []
  if (explicit.length) return explicit
  return [
    '当前数据来自固定仿真场景，不代表现场实时观测。',
    '候选链取决于案例库覆盖，不能解释为事故发生概率。'
  ]
})
</script>

<template>
  <section class="warning-assessment-result" aria-labelledby="warning-result-title">
    <header>
      <div><span>预警结论</span><h3 id="warning-result-title">{{ statusModel.title }}</h3></div>
      <strong :data-status="result?.status || 'unknown'">{{ statusModel.label }}</strong>
    </header>
    <p class="warning-assessment-result__description">{{ statusModel.description }}</p>

    <S4jPanel compact title="异常传感器" class="warning-observed-sensors">
      <div v-if="observedSensorIds.length" class="warning-observed-sensors__list">
        <span v-for="sensorId in observedSensorIds" :key="sensorId">{{ sensorId }}</span>
      </div>
      <p v-else>当前结果未记录异常传感器。</p>
    </S4jPanel>

    <CandidateChainList v-if="candidateChains.length" :candidates="candidateChains" @open-accident="emit('open-accident', $event)" />

    <S4jPanel compact title="适用限制" class="warning-limitations">
      <ul><li v-for="item in limitations" :key="item">{{ item }}</li></ul>
    </S4jPanel>
  </section>
</template>

<style scoped>
.warning-assessment-result { padding: 14px; }.warning-assessment-result > header { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; }.warning-assessment-result > header span { color: var(--s4j-accent-hover); font-size:var(--s4j-text-base); }.warning-assessment-result h3 { margin: 4px 0 0; font-size: var(--s4j-text-lg); line-height: 1.45; }.warning-assessment-result > header strong { flex: 0 0 auto; padding: 5px 9px; border-radius: 999px; background: var(--s4j-accent-bg); color: var(--s4j-accent-soft); font-size:var(--s4j-text-base); }.warning-assessment-result > header strong[data-status="abnormal_insufficient_evidence"] { background: color-mix(in srgb, var(--risk-medium) 13%, transparent); color: var(--risk-medium); }.warning-assessment-result > header strong[data-status="prediction"] { background: color-mix(in srgb, var(--risk-extreme) 13%, transparent); color: var(--risk-high); }
.warning-assessment-result__description { margin: 9px 0 14px; color: var(--s4j-text-secondary); font-size:var(--s4j-text-md); line-height: 1.65; }.warning-observed-sensors p { margin: 0; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); }.warning-observed-sensors__list { display: flex; flex-wrap: wrap; gap: 7px; }.warning-observed-sensors__list span { padding: 6px 9px; border-radius: var(--s4j-radius-control); background: color-mix(in srgb, var(--risk-extreme) 10%, transparent); color: var(--risk-high); font-family: var(--s4j-font-mono); font-size:var(--s4j-text-base); }.warning-limitations { margin-top: 12px; }.warning-limitations ul { margin: 0; padding-left: 20px; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); line-height: 1.65; }
</style>
