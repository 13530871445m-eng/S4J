<script setup>
import { computed } from 'vue'

const props = defineProps({
  consequence: { type: Object, default: () => ({}) }
})

const result = computed(() => props.consequence || {})
const crossings = computed(() => result.value.thresholdCrossings || [])
const aeglWindows = computed(() => result.value.aeglWindows || [])
const eventTree = computed(() => result.value.eventTree || null)
const probit = computed(() => result.value.probit || null)
const branchLabels = {
  'combustion-possible': '可能进入燃爆区间',
  'flammable-alarm': '已达 25% LEL 可燃报警',
  'below-lfl': '低于可燃报警阈值',
  'not-applicable': '不适用（未声明 LFL）'
}
const ignitionModeLabels = { pyrophoric: '自燃/自着火', flammable: '可燃（需点火源）' }
</script>

<template>
  <section class="consequence-panel" aria-labelledby="consequence-panel-title">
    <h3 id="consequence-panel-title">后果评估（阈值越阈 / AEGL 时间窗 / 燃爆分支）</h3>
    <p class="candidate-note">阈值、AEGL 与 Probit 均为 candidate 来源；AEGL-1 = NR 条目不参与数值越阈。</p>
    <table v-if="crossings.length">
      <caption>阈值越阈</caption>
      <thead><tr><th>条目</th><th>区域</th><th>阈值 ppm</th><th>峰值 ppm</th><th>越阈时刻 s</th><th>持续 s</th><th>状态</th></tr></thead>
      <tbody>
        <tr v-for="item in crossings" :key="item.id || item.label">
          <td>{{ item.label || item.id }}</td>
          <td>{{ item.zone }}</td>
          <td>{{ item.valuePpm ?? 'NR' }}</td>
          <td>{{ item.peakObservedPpm ?? '—' }}</td>
          <td>{{ item.timeSeconds ?? '—' }}</td>
          <td>{{ item.durationAboveSeconds ?? '—' }}</td>
          <td>{{ item.notRecommended ? 'AEGL-1 NR（不越阈）' : (item.crossed ? '已越阈' : '未越阈') }}</td>
        </tr>
      </tbody>
    </table>
    <table v-if="aeglWindows.length">
      <caption>AEGL 时间窗</caption>
      <thead><tr><th>等级</th><th>暴露桶 min</th><th>采用时长 min</th><th>阈值 ppm</th><th>峰值 ppm</th><th>越阈</th></tr></thead>
      <tbody>
        <tr v-for="item in aeglWindows" :key="`${item.level}-${item.durationMinutes}`">
          <td>{{ item.level }}</td>
          <td>{{ item.durationMinutes }}</td>
          <td>{{ item.declaredDurationMinutes ?? '—' }}</td>
          <td>{{ item.notRecommended ? 'NR' : (item.valuePpm ?? '未声明') }}</td>
          <td>{{ item.peakObservedPpm ?? '—' }}</td>
          <td>{{ item.notRecommended ? 'NR' : (item.crossed ? '是' : '否') }}</td>
        </tr>
      </tbody>
    </table>
    <div v-if="eventTree" class="event-tree">
      <h4>燃爆分支</h4>
      <p>分支：{{ branchLabels[eventTree.branch] || eventTree.branch }}；模式：{{ ignitionModeLabels[eventTree.ignitionMode] || '—' }}；点燃概率：{{ eventTree.probability ?? '不估计' }}；LFL：{{ eventTree.lflPpm ?? '—' }} ppm；区域峰值：{{ eventTree.zonePeakPpm ?? '—' }} ppm</p>
    </div>
    <div v-if="probit" class="probit">
      <h4>Probit 毒理</h4>
      <p v-if="probit.status === 'complete'">致死概率：{{ probit.probability ?? '—' }}；时间积分剂量：{{ probit.integratedDose ?? '—' }} {{ probit.doseUnit || '' }}（{{ probit.doseMethod || '—' }}）</p>
      <p v-else>状态：{{ probit.status }}（{{ probit.code || '未提供带来源系数' }}）</p>
    </div>
  </section>
</template>

<style scoped>
.consequence-panel { display: grid; gap: 10px; margin-top: 12px; }
h3 { margin: 0; font-size: var(--s4j-text-lg); }
h4 { margin: 0 0 4px; font-size: var(--s4j-text-md); }
p { margin: 0; color: var(--s4j-text-secondary); font-size: 16px; }
.candidate-note { color: var(--risk-medium); }
table { width: 100%; border-collapse: collapse; font-size: 16px; }
caption { text-align: left; color: var(--s4j-text-secondary); padding-bottom: 4px; }
th, td { border: 1px solid var(--s4j-border); padding: 8px; text-align: left; }
.event-tree, .probit { padding: 10px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); }
</style>
