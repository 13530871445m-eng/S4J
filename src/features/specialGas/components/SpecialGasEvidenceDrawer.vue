<script setup>
import { computed } from 'vue'
import S4jDrawer from '@/components/ui/S4jDrawer.vue'
const props = defineProps({
  open: { type: Boolean, default: false },
  records: { type: Array, default: () => [] },
  selectedRef: { type: String, default: '' },
  relatedCases: { type: Array, default: () => [] }
})
const emit = defineEmits(['close', 'select'])
const selected = computed(() => props.records.find((item) => item.id === props.selectedRef || item.sourceRef === props.selectedRef) || props.records[0] || null)
function statusText(value) {
  if (value === 'candidate') return '待原件核验'
  return value || '未说明'
}
</script>
<template>
  <S4jDrawer :open="open" title="证据来源" @close="$emit('close')">
    <div v-if="records.length" class="evidence-layout">
      <nav class="record-list" aria-label="证据记录列表">
        <button v-for="record in records" :key="record.id" type="button" :class="{ active: record.id === selected?.id }" @click="emit('select', record.id)">{{ record.sourceRef || record.id }}</button>
      </nav>
      <div v-if="selected" class="evidence">
        <strong>{{ selected.sourceRef }}</strong>
        <p>{{ selected.text }}</p>
        <dl>
          <div><dt>定位</dt><dd>{{ selected.sourceLocator }}</dd></div>
          <div><dt>核验状态</dt><dd>{{ statusText(selected.validationStatus) }}</dd></div>
        </dl>
        <p v-if="selected.validationStatus === 'candidate'" class="warning">候选来源不能支持正式发布</p>
      </div>
    </div>
    <p v-else>暂无证据记录。</p>
    <section class="related-cases" aria-labelledby="related-cases-title">
      <h3 id="related-cases-title">相似历史事故</h3>
      <p v-if="!relatedCases.length">暂无相似历史事故召回。</p>
      <ul v-else>
        <li v-for="item in relatedCases" :key="item.accidentId">{{ item.title || item.accidentId }}</li>
      </ul>
    </section>
  </S4jDrawer>
</template>
<style scoped>
.evidence-layout { display:grid; gap:14px; } .record-list { display:flex; flex-wrap:wrap; gap:8px; } .record-list button { min-height:40px; padding:6px 10px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); color:var(--s4j-text-primary); background:var(--s4j-surface-overlay); } .record-list button.active { border-color:var(--s4j-accent-hover); color:var(--s4j-accent-soft); } .evidence { display:grid; gap:12px; } .evidence p { margin:0; font-size:var(--s4j-text-md); } dl { display:grid; gap:10px; } dl div { display:grid; grid-template-columns:90px 1fr; gap:8px; } dt { color:var(--s4j-text-secondary); font-size:var(--s4j-text-base); } dd { margin:0; font-size:var(--s4j-text-md); overflow-wrap:anywhere; } .warning { color:var(--risk-medium); font-size:var(--s4j-text-md); }
.related-cases { display:grid; gap:8px; margin-top:16px; } .related-cases h3 { margin:0; font-size:var(--s4j-text-md); } .related-cases ul { margin:0; padding-left:18px; }
</style>
