<template>
<div class="dark-panel q-pa-md view-filter">
    <div class="filter-hint">选中表示不显示</div>
    <div class="q-gutter-sm">
      <q-checkbox v-model="visData.filterOfNode" size="xs" v-for="val in list" :val="val" :label=val color="teal" />
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { usevisData } from '@/stores/visData'

const visData = usevisData();
const list = ["事故", "直接原因", "间接原因", "工艺设备", "单元操作", "工艺操作", "运营阶段", "事故类型", "行业", "省份", "化工工艺"];
</script>

<style scoped>
.view-filter {
  background: var(--s4j-surface);
  color: var(--s4j-text-primary);
}
.filter-hint {
  font-size: 12px;
  color: var(--s4j-text-secondary);
  margin-bottom: 8px;
}
</style>
