<script setup>
import S4jDataTable from '@/components/ui/S4jDataTable.vue'
defineProps({ rows: { type: Array, default: () => [] }, canWrite: { type: Boolean, default: false } })
defineEmits(['open-evidence', 'promote'])
</script>
<template>
  <S4jDataTable title="FMEA" min-width="720px">
    <thead><tr><th>部件</th><th>功能</th><th>失效模式</th><th>S/O/D</th><th>排序分值</th><th>证据</th><th>台账</th></tr></thead>
    <tbody>
      <tr v-for="row in rows" :key="row.id || row.component">
        <td>{{ row.component }}</td>
        <td>{{ row.function || '—' }}</td>
        <td>{{ row.failureMode || '—' }}</td>
        <td>{{ row.severity ?? '—' }}/{{ row.occurrence ?? '—' }}/{{ row.detectability ?? '—' }}</td>
        <td>{{ row.rankingScore ?? '—' }}<small>（仅用于排序）</small></td>
        <td><button type="button" @click="$emit('open-evidence', row.evidenceRefs?.[0])">查看</button></td>
        <td><button v-if="canWrite" type="button" @click="$emit('promote', { findingKind: 'fmea', findingRef: row.id || row.component, title: row.failureMode || row.component })">转台账</button></td>
      </tr>
    </tbody>
  </S4jDataTable>
</template>
<style scoped>small { display:block; color:var(--s4j-text-secondary); font-size:var(--s4j-text-base); } button { min-height:44px; padding:0 10px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); color:var(--s4j-accent); background:transparent; cursor:pointer; transition:border-color var(--s4j-duration-fast) var(--s4j-ease-expo); } button:hover { border-color:var(--s4j-border-hover); }</style>
