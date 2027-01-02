<script setup>
import { computed, ref, watch } from 'vue'

const props = defineProps({
  tradeoff: { type: Object, default: null },
  runId: { type: String, default: '' }
})
const emit = defineEmits(['rescan'])
const voting = ref('1oo2')
const location = ref('cabinet-exhaust')
const candidates = computed(() => props.tradeoff?.candidates || [])
const selected = computed(() => candidates.value.find((item) => item.voting === voting.value && item.detectorLocation === location.value) || props.tradeoff?.recommended || null)
watch(() => props.tradeoff, (value) => {
  if (value?.recommended) {
    voting.value = value.recommended.voting
    location.value = value.recommended.detectorLocation
  }
}, { immediate: true })
</script>

<template>
  <section class="tradeoff-simulator" aria-labelledby="tradeoff-title">
    <h3 id="tradeoff-title">联锁权衡推演</h3>
    <p>比较防误切停产与联锁切源。结果为研究级扫描，不代表现场 SIL 验证。</p>
    <div class="tradeoff-controls">
      <label for="tradeoff-voting">表决逻辑</label>
      <select id="tradeoff-voting" v-model="voting">
        <option value="1oo1">1oo1</option>
        <option value="1oo2">1oo2</option>
        <option value="2oo2">2oo2</option>
        <option value="2oo3">2oo3</option>
      </select>
      <label for="tradeoff-location">探头位置</label>
      <select id="tradeoff-location" v-model="location">
        <option value="cabinet-exhaust">气柜排风口</option>
        <option value="cabinet-interior">气柜内部</option>
        <option value="room">房间</option>
        <option value="vmb">VMB</option>
        <option value="scrubber-inlet">洗涤塔入口</option>
      </select>
      <button type="button" :disabled="!runId" @click="emit('rescan', { votingPolicies: [voting], detectorLocations: [location] })">按当前选择重扫</button>
    </div>
    <p v-if="selected">当前组合：{{ selected.voting }} / {{ selected.detectorLocation }}；切源时刻 {{ selected.tripTimeSeconds ?? '未触发' }} s；误切评分 {{ selected.spuriousTripScore }}；拒动 PFD 评分 {{ selected.pfdScore ?? '—' }}；漏切 {{ selected.missedTrip ? '是' : '否' }}。</p>
    <p v-else>完成一次分析后显示权衡候选。</p>
    <p v-if="tradeoff?.assumptions" class="assumption-note">评分相对 1oo1 归一：单探测器拒动概率 {{ tradeoff.assumptions.singleDetectorFailureProbability }}、误报概率 {{ tradeoff.assumptions.singleDetectorSpuriousProbability }}。</p>
    <table v-if="candidates.length">
      <caption>表决与探头选址扫描</caption>
      <thead><tr><th>表决</th><th>位置</th><th>切源时刻 s</th><th>误切评分</th><th>拒动 PFD 评分</th><th>漏切</th></tr></thead>
      <tbody>
        <tr v-for="item in candidates" :key="`${item.voting}-${item.detectorLocation}`">
          <td>{{ item.voting }}</td>
          <td>{{ item.detectorLocation }}</td>
          <td>{{ item.tripTimeSeconds ?? '—' }}</td>
          <td>{{ item.spuriousTripScore }}</td>
          <td>{{ item.pfdScore ?? '—' }}</td>
          <td>{{ item.missedTrip ? '是' : '否' }}</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.tradeoff-simulator { display: grid; gap: 10px; margin-top: 12px; }
h3 { margin: 0; font-size: var(--s4j-text-lg); }
p { margin: 0; color: var(--s4j-text-secondary); font-size: 16px; }
.assumption-note { font-size: var(--s4j-text-base); }
.tradeoff-controls { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 8px 12px; align-items: center; }
label { color: var(--s4j-text-secondary); font-size: 16px; }
select, button { min-height: 44px; font-size: 16px; padding: 0 10px; }
table { width: 100%; border-collapse: collapse; font-size: 16px; }
th, td { border: 1px solid var(--s4j-border); padding: 8px; text-align: left; }
</style>
