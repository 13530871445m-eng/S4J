<script setup>
import { computed } from 'vue'

const props = defineProps({
  modelValue: { type: Object, default: null },
  disabled: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue'])

const annotation = computed(() => props.modelValue || { informationSufficient: true, retrievalJudgments: [], trace: { nodes: [], edges: [] } })

function update(next) {
  emit('update:modelValue', next)
}

function updateJudgment(index, patch) {
  const retrievalJudgments = annotation.value.retrievalJudgments.map((item, itemIndex) => (
    itemIndex === index ? { ...item, ...patch } : item
  ))
  update({ ...annotation.value, retrievalJudgments })
}

function updateNode(index, patch) {
  const nodes = (annotation.value.trace?.nodes || []).map((item, itemIndex) => (
    itemIndex === index ? { ...item, ...patch } : item
  ))
  update({ ...annotation.value, trace: { ...(annotation.value.trace || {}), nodes, edges: annotation.value.trace?.edges || [] } })
}

function removeNode(index) {
  const nodes = (annotation.value.trace?.nodes || []).filter((_, itemIndex) => itemIndex !== index)
  update({ ...annotation.value, trace: { ...(annotation.value.trace || {}), nodes, edges: annotation.value.trace?.edges || [] } })
}
</script>

<template>
  <section class="structured-merge" aria-labelledby="structured-merge-title">
    <h3 id="structured-merge-title">结构化合并标注</h3>
    <p>按原文证据点选保留项，不再手写 JSON。</p>
    <label class="field">
      <input id="merge-information-sufficient" type="checkbox" :checked="annotation.informationSufficient !== false" :disabled="disabled" @change="update({ ...annotation, informationSufficient: $event.target.checked })" />
      原文信息充分
    </label>
    <div v-for="(item, index) in annotation.retrievalJudgments" :key="item.candidateId || index" class="merge-row">
      <strong>{{ item.candidateId || `候选 ${index + 1}` }}</strong>
      <label :for="`merge-grade-${index}`">相关度</label>
      <select :id="`merge-grade-${index}`" :value="item.grade" :disabled="disabled" @change="updateJudgment(index, { grade: Number($event.target.value) })">
        <option :value="0">0</option>
        <option :value="1">1</option>
        <option :value="2">2</option>
        <option :value="3">3</option>
      </select>
      <label :for="`merge-reason-${index}`">理由</label>
      <input :id="`merge-reason-${index}`" :value="item.reason || ''" :disabled="disabled" @input="updateJudgment(index, { reason: $event.target.value })" />
    </div>
    <div v-for="(node, index) in annotation.trace?.nodes || []" :key="node.id || index" class="merge-row">
      <strong>{{ node.id || `节点 ${index + 1}` }}</strong>
      <label :for="`merge-node-${index}`">节点名称</label>
      <input :id="`merge-node-${index}`" :value="node.label || ''" :disabled="disabled" @input="updateNode(index, { label: $event.target.value })" />
      <button type="button" :disabled="disabled" @click="removeNode(index)">移除节点</button>
    </div>
  </section>
</template>

<style scoped>
.structured-merge { display: grid; gap: 10px; }
.field, .merge-row { display: grid; gap: 6px; }
.merge-row { padding: 10px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); }
label { color: var(--s4j-text-secondary); font-size: 16px; }
input, select { min-height: 44px; padding: 0 10px; font-size: 16px; }
button { min-height: 40px; }
</style>
