<script setup>
import AgentToolCard from './AgentToolCard.vue'

defineProps({
  run: { type: Object, required: true }
})
</script>

<template>
  <section class="agent-run-timeline" role="region" aria-label="工具运行时间线">
    <header class="timeline-header">
      <h3>工具时间线</h3>
      <span class="run-status" data-testid="run-status-badge">{{ run.status }}</span>
    </header>

    <ol v-if="run.tools && run.tools.length" class="timeline-list" role="list">
      <AgentToolCard
        v-for="tool in run.tools"
        :key="tool.callId || tool.toolName"
        :tool="tool"
      />
    </ol>

    <p v-else class="timeline-empty" role="status">等待工具启动</p>
  </section>
</template>

<style scoped>
.agent-run-timeline {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.timeline-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.timeline-header h3 {
  margin: 0;
  font-size:var(--s4j-text-md);
  font-weight: 700;
  color: var(--s4j-text-primary);
}
.run-status {
  padding: 2px 10px;
  border: 1px solid var(--s4j-border);
  border-radius: 999px;
  font-size:var(--s4j-text-xs);
  color: var(--s4j-accent-soft);
}
.timeline-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.timeline-empty {
  margin: 0;
  padding: 16px;
  text-align: center;
  color: var(--s4j-text-secondary);
  font-size:var(--s4j-text-base);
  border: 1px dashed var(--s4j-border);
  border-radius: var(--s4j-radius-control);
}
</style>
