<script setup>
import S4jEmptyState from '@/components/ui/S4jEmptyState.vue'

defineProps({
  sessions: { type: Array, default: () => [] },
  activeId: { type: String, default: null }
})

const emit = defineEmits(['select', 'create', 'rename', 'remove'])
</script>

<template>
  <div class="agent-session-list" role="region" aria-label="Agent 会话列表">
    <header class="session-list-header">
      <h2>会话</h2>
      <button
        type="button"
        class="new-session-btn"
        data-testid="new-session-btn"
        aria-label="新建会话"
        @click="emit('create')"
      >
        <span aria-hidden="true">+</span> 新建
      </button>
    </header>

    <ul v-if="sessions.length" class="session-items" role="list">
      <li v-for="session in sessions" :key="session.id" class="session-row">
        <button
          type="button"
          class="session-item"
          :class="{ active: session.id === activeId }"
          :data-testid="`session-item-${session.id}`"
          :aria-current="session.id === activeId ? 'true' : undefined"
          :title="session.title"
          @click="emit('select', session.id)"
        >
          <span class="session-title">{{ session.title }}</span>
          <span
            v-if="session.status && session.status !== 'active'"
            class="session-status"
          >{{ session.status }}</span>
        </button>
        <button
          type="button"
          class="session-remove"
          :data-testid="`session-remove-${session.id}`"
          :aria-label="`删除会话 ${session.title}`"
          @click="emit('remove', session)"
        >删除</button>
      </li>
    </ul>

    <S4jEmptyState v-else title="尚无会话" description="新建会话后即可开始安全分析。">
      <template #action>
        <button type="button" class="new-session-btn" @click="emit('create')">新建会话</button>
      </template>
    </S4jEmptyState>
  </div>
</template>

<style scoped>
.agent-session-list {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  padding: 12px 8px;
  background: color-mix(in srgb, var(--s4j-surface-muted) 60%, transparent);
  border-right: 1px solid var(--s4j-border);
}
.session-list-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 6px 10px;
}
.session-list-header h2 {
  margin: 0;
  font-size:var(--s4j-text-md);
  font-weight: 700;
  color: var(--s4j-text-primary);
}
.new-session-btn {
  min-height: 40px;
  padding: 0 12px;
  border: 1px solid color-mix(in srgb, var(--s4j-accent) 40%, transparent);
  border-radius: var(--s4j-radius-control);
  background: var(--s4j-accent-bg);
  color: var(--s4j-accent-soft);
  font-size:var(--s4j-text-base);
  cursor: pointer;
}
.new-session-btn:hover,
.new-session-btn:focus-visible {
  background: color-mix(in srgb, var(--s4j-accent) 22%, transparent);
  outline: none;
}
.session-row { display: flex; align-items: center; gap: 4px; }
.session-remove { flex: 0 0 auto; min-width: 40px; min-height: 40px; padding: 0 8px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: transparent; color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); cursor: pointer; }
.session-remove:hover, .session-remove:focus-visible { color: var(--risk-high); border-color: color-mix(in srgb, var(--s4j-danger) 45%, transparent); }
.session-items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  overflow-y: auto;
  flex: 1;
  min-height: 0;
}
.session-item {
  width: 100%;
  min-height: 40px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: var(--s4j-radius-control);
  background: transparent;
  color: var(--s4j-text-soft);
  text-align: left;
  cursor: pointer;
  font-size:var(--s4j-text-base);
}
.session-item:hover,
.session-item:focus-visible {
  border-color: color-mix(in srgb, var(--s4j-accent) 30%, transparent);
  background: var(--s4j-accent-bg);
  outline: none;
}
.session-item.active {
  border-color: color-mix(in srgb, var(--s4j-accent) 50%, transparent);
  background: color-mix(in srgb, var(--s4j-accent) 16%, transparent);
  color: var(--s4j-text-primary);
}
.session-title {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.session-status {
  flex: 0 0 auto;
  font-size:var(--s4j-text-xs);
  color: var(--s4j-text-secondary);
}
.session-empty {
  margin: 24px 8px;
  text-align: center;
  color: var(--s4j-text-secondary);
  font-size:var(--s4j-text-base);
}
</style>
