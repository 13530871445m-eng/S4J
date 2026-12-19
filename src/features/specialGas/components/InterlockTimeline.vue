<script setup>
defineProps({ events: { type: Array, default: () => [] } })
</script>

<template>
  <section class="interlock-timeline" aria-labelledby="interlock-title">
    <h3 id="interlock-title">联锁时间线</h3>
    <p v-if="!events.length" class="empty">暂无联锁事件或输入不足。</p>
    <ol v-else><li v-for="event in events" :key="`${event.kind}-${event.timeSeconds}`" :data-event="event.kind"><strong>{{ event.kind }}</strong><span>{{ event.timeSeconds }} s</span><em>{{ event.source || '未标记' }}</em></li></ol>
  </section>
</template>

<style scoped>
.interlock-timeline { display: grid; gap: 10px; } h3 { margin: 0; font-size:var(--s4j-text-lg); } ol { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; } li { display: grid; grid-template-columns: minmax(120px,1fr) 80px minmax(90px,auto); gap: 10px; padding: 10px; border-left: 3px solid var(--s4j-accent-soft); background: var(--s4j-surface-overlay); font-size:var(--s4j-text-md); } li span,li em { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); font-style: normal; } .empty { color: var(--s4j-text-secondary); font-size:var(--s4j-text-md); }
</style>

