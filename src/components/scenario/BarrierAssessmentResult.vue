<template>
  <section class="barrier-assessment-result" aria-labelledby="barrier-result-title">
    <header><div><span>屏障评估结论</span><h3 id="barrier-result-title">{{ resultTitle }}</h3></div><strong>{{ healthText }}</strong></header>
    <p v-if="result?.healthScore === null || result?.healthScore === undefined" class="barrier-assessment-result__empty">已记录的有效屏障状态不足，暂无可计算的屏障健康度。</p>
    <template v-else>
      <div class="barrier-metrics">
        <article><span>屏障健康度：</span><strong>{{ healthText }}</strong></article>
        <article><span>数据完整度：</span><strong>{{ completenessText }}</strong></article>
        <article><span>已知状态：</span><strong>{{ result.coverage?.known ?? '—' }} / {{ result.coverage?.relevant ?? '—' }}</strong></article>
      </div>
      <S4jPanel compact title="薄弱屏障" class="barrier-result-section"><ul v-if="result.weakBarriers?.length"><li v-for="(barrier, index) in result.weakBarriers" :key="barrier.id || barrier.barrierId || index"><strong>{{ barrier.name || barrier.id || barrier.barrierId || barrier }}</strong><span>{{ stateText(barrier.state) }}</span></li></ul><p v-else>当前已知屏障中未发现退化或失效项。</p></S4jPanel>
      <S4jPanel compact title="防护缺口" class="barrier-result-section"><ul v-if="result.protectionGaps?.length"><li v-for="(gap, index) in result.protectionGaps" :key="gap.id || `${gap.barrierId || 'gap'}-${index}`">{{ gap.explanation || gap.name || gap.label || gap }}</li></ul><p v-else>当前已知状态未形成可列出的防护缺口。</p></S4jPanel>
    </template>
    <p class="barrier-boundary">该结果只描述独立屏障状态，不改变事故溯源结论，也不代表事故发生概率。</p>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import S4jPanel from '@/components/ui/S4jPanel.vue'

const props = defineProps({ result: { type: Object, default: null } })

function percentage(value) {
  if (!Number.isFinite(Number(value))) return '不可计算'
  const numeric = Number(value)
  return `${Math.round((numeric <= 1 ? numeric * 100 : numeric))}%`
}

const healthText = computed(() => percentage(props.result?.healthScore))
const completenessText = computed(() => percentage(props.result?.confidence))
const resultTitle = computed(() => {
  const value = Number(props.result?.healthScore)
  if (!Number.isFinite(value)) return '有效状态不足，需要继续补充'
  const normalized = value > 1 ? value / 100 : value
  if (normalized >= 0.8) return '屏障总体状态良好'
  if (normalized >= 0.6) return '屏障状态需要关注'
  return '存在明显薄弱屏障'
})

function stateText(state) {
  return ({ normal: '正常', degraded: '退化', failed: '失效', unknown: '未知' })[state] || '待确认'
}
</script>

<style scoped>
.barrier-assessment-result { padding: 14px; }.barrier-assessment-result > header { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; }.barrier-assessment-result > header span { color: var(--s4j-accent-hover); font-size:var(--s4j-text-base); }.barrier-assessment-result h3 { margin: 4px 0 0; font-size: var(--s4j-text-lg); line-height: 1.45; }.barrier-assessment-result > header > strong { flex: 0 0 auto; padding: 6px 10px; border-radius: 999px; background: var(--s4j-accent-bg); color: var(--s4j-accent-soft); font-size:var(--s4j-text-base); }.barrier-assessment-result__empty { margin: 14px 0; padding: 18px; border: 1px dashed var(--s4j-border); border-radius: var(--s4j-radius-control); color: var(--s4j-text-secondary); font-size:var(--s4j-text-md); line-height: 1.6; text-align: center; }
.barrier-metrics { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 9px; margin-top: 14px; }.barrier-metrics article { display: grid; gap: 5px; padding: 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); }.barrier-metrics span { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); }.barrier-metrics strong { font-size:var(--s4j-text-lg); }.barrier-result-section { margin-top: 12px; }.barrier-result-section ul { display: grid; gap: 7px; margin: 0; padding: 0; list-style: none; }.barrier-result-section li { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 8px; border-radius: var(--s4j-radius-control); background: color-mix(in srgb, var(--s4j-surface) 48%, transparent); color: var(--s4j-text-soft); font-size:var(--s4j-text-base); line-height: 1.55; }.barrier-result-section li span { color: var(--risk-high); }.barrier-result-section p { margin: 0; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); line-height: 1.55; }.barrier-boundary { margin: 12px 0 0; padding: 9px 10px; border-left: 3px solid var(--s4j-info); background: color-mix(in srgb, var(--s4j-info) 10%, transparent); color: var(--s4j-info); font-size:var(--s4j-text-base); line-height: 1.55; }
@media (max-width: 720px) { .barrier-metrics { grid-template-columns: 1fr; } }
</style>
