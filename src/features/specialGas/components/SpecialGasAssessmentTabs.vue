<script setup>
import { ref } from 'vue'
import FmeaTable from './FmeaTable.vue'
import HazopTable from './HazopTable.vue'
import LopaTable from './LopaTable.vue'
defineProps({
  fmea: { type: Object, default: () => ({}) },
  hazop: { type: Object, default: () => ({}) },
  lopa: { type: Object, default: () => ({}) },
  compliance: { type: Object, default: () => ({}) },
  canWrite: { type: Boolean, default: false }
})
const active = ref('fmea')
defineEmits(['open-evidence', 'promote'])
</script>
<template>
  <section class="assessment-tabs">
    <nav>
      <button v-for="tab in [['fmea', 'FMEA'], ['hazop', 'HAZOP'], ['lopa', 'LOPA'], ['compliance', '合规规则']]" :key="tab[0]" type="button" :class="{ active: active === tab[0] }" @click="active = tab[0]">{{ tab[1] }}</button>
    </nav>
    <FmeaTable v-if="active === 'fmea'" :rows="fmea.rows" :can-write="canWrite" @open-evidence="$emit('open-evidence', $event)" @promote="$emit('promote', $event)" />
    <HazopTable v-else-if="active === 'hazop'" :deviations="hazop.deviations" :can-write="canWrite" @open-evidence="$emit('open-evidence', $event)" @promote="$emit('promote', $event)" />
    <LopaTable v-else-if="active === 'lopa'" :result="lopa" :can-write="canWrite" @promote="$emit('promote', $event)" />
    <div v-else class="compliance-table">
      <p class="candidate-note">规则条文为 candidate，需人工核对原件后才可签字；总体状态：{{ compliance.status || '—' }}。</p>
      <table v-if="(compliance.rules || []).length">
        <caption>规范符合性明细（SG-R01..SG-R10）</caption>
        <thead><tr><th>规则</th><th>标题</th><th>状态</th><th>说明</th><th>来源定位</th></tr></thead>
        <tbody>
          <tr v-for="rule in compliance.rules" :key="rule.id">
            <td>{{ rule.id }}</td>
            <td>{{ rule.title }}</td>
            <td>{{ rule.status }}</td>
            <td>{{ rule.detail }}</td>
            <td>{{ rule.sourceRef }} {{ rule.sourceLocator }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else>尚无合规规则评估结果。</p>
    </div>
  </section>
</template>
<style scoped>
.assessment-tabs { display: grid; gap: 12px; }
nav { display: flex; flex-wrap: wrap; gap: 8px; }
button { min-height: 44px; padding: 0 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); color: var(--s4j-text-secondary); background: transparent; cursor: pointer; }
button.active { color: var(--s4j-accent-soft); border-color: var(--s4j-accent); }
.compliance-table { display: grid; gap: 8px; }
.candidate-note { margin: 0; color: var(--risk-medium); font-size: 16px; }
table { width: 100%; border-collapse: collapse; font-size: 16px; }
caption { text-align: left; color: var(--s4j-text-secondary); padding-bottom: 4px; }
th, td { border: 1px solid var(--s4j-border); padding: 8px; text-align: left; vertical-align: top; }
</style>
