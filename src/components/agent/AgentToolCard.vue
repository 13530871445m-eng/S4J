<script setup>
import { computed } from 'vue'

const props = defineProps({
  tool: { type: Object, required: true }
})

const isResearch = computed(() => props.tool?.modelStatus === 'research' || props.tool?.modelStatus === 'disabled')
const elapsedLabel = computed(() => {
  const ms = props.tool?.elapsedMs
  if (ms == null) return '—'
  if (ms < 1000) return `${ms} ms`
  return `${(ms / 1000).toFixed(1)} s`
})
</script>

<template>
  <li class="agent-tool-card" role="listitem" :data-testid="`tool-card-${tool.callId}`">
    <div class="tool-header">
      <span class="tool-name">{{ tool.toolName || '未命名工具' }}</span>
      <span class="tool-status" :data-testid="`tool-status-${tool.callId}`">{{ tool.status }}</span>
    </div>
    <dl class="tool-meta">
      <div class="meta-row">
        <dt>耗时</dt>
        <dd>{{ elapsedLabel }}</dd>
      </div>
      <div v-if="tool.retried" class="meta-row">
        <dt>重试</dt>
        <dd>已重试</dd>
      </div>
    </dl>
    <ul v-if="tool.limitations && tool.limitations.length" class="tool-limitations" aria-label="局限性">
      <li v-for="(limitation, idx) in tool.limitations" :key="idx">{{ limitation }}</li>
    </ul>
    <p v-if="isResearch" class="tool-research-badge" role="note">
      研究能力，不能作为已验证结论
    </p>
  </li>
</template>

<style scoped>
.agent-tool-card {
  list-style: none;
  padding: 10px 12px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-control);
  background: color-mix(in srgb, var(--s4j-surface) 60%, transparent);
}
.tool-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.tool-name {
  font-size:var(--s4j-text-base);
  font-weight: 600;
  color: var(--s4j-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tool-status {
  flex: 0 0 auto;
  padding: 1px 8px;
  border: 1px solid var(--s4j-border);
  border-radius: 999px;
  font-size:var(--s4j-text-xs);
  color: var(--s4j-accent-soft);
}
.tool-meta {
  margin: 0;
  display: flex;
  gap: 12px;
}
.meta-row {
  display: flex;
  gap: 4px;
  font-size:var(--s4j-text-sm);
}
.meta-row dt {
  color: var(--s4j-text-secondary);
}
.meta-row dd {
  margin: 0;
  color: var(--s4j-text-primary);
}
.tool-limitations {
  list-style: none;
  margin: 6px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tool-limitations li {
  font-size:var(--s4j-text-sm);
  color: var(--risk-medium);
  padding-left: 12px;
  position: relative;
}
.tool-limitations li::before {
  content: '!';
  position: absolute;
  left: 0;
  color: var(--risk-medium);
  font-weight: 700;
}
.tool-research-badge {
  margin: 6px 0 0;
  padding: 4px 8px;
  border: 1px solid color-mix(in srgb, var(--risk-medium) 40%, transparent);
  border-radius: var(--s4j-radius-control);
  background: color-mix(in srgb, var(--risk-medium) 10%, transparent);
  color: var(--risk-medium);
  font-size:var(--s4j-text-xs);
}
</style>
