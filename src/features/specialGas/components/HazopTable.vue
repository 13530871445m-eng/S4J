<script setup>
import S4jDataTable from '@/components/ui/S4jDataTable.vue'
defineProps({ deviations: { type: Array, default: () => [] }, canWrite: { type: Boolean, default: false } })
defineEmits(['open-evidence', 'promote'])
</script>
<template>
  <S4jDataTable title="HAZOP" min-width="680px">
    <thead><tr><th>节点</th><th>引导词</th><th>偏差</th><th>后果</th><th>证据</th><th>台账</th></tr></thead>
    <tbody>
      <tr v-for="row in deviations" :key="row.id">
        <td>{{ row.parameter || '—' }}</td>
        <td>{{ row.guideword }}</td>
        <td>{{ row.deviation }}</td>
        <td>{{ row.consequences?.join?.('、') || row.consequences || '—' }}</td>
        <td><button type="button" @click="$emit('open-evidence', row.evidenceRefs?.[0])">查看</button></td>
        <td><button v-if="canWrite" type="button" @click="$emit('promote', { findingKind: 'hazop', findingRef: row.id, title: row.deviation })">转台账</button></td>
      </tr>
    </tbody>
  </S4jDataTable>
</template>
<style scoped>button { min-height:44px; padding:0 10px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); color:var(--s4j-accent); background:transparent; cursor:pointer; transition:border-color var(--s4j-duration-fast) var(--s4j-ease-expo); } button:hover { border-color:var(--s4j-border-hover); }</style>
