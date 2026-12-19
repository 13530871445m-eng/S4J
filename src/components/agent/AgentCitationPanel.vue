<script setup>
import { computed } from 'vue'

const props = defineProps({
  claims: { type: Array, default: () => [] },
  highlightedRef: { type: String, default: '' }
})

const emit = defineEmits(['select'])

const allRefs = computed(() => {
  const result = []
  for (const claim of props.claims || []) {
    const refs = claim?.evidenceRefs || []
    for (const ref of refs) {
      if (ref && !result.includes(ref)) result.push(ref)
    }
  }
  return result
})

function selectRef(ref) {
  emit('select', ref)
}
</script>

<template>
  <section class="agent-citation-panel" role="region" aria-label="引用来源">
    <header class="citation-header">
      <h3>引用来源</h3>
    </header>

    <ul v-if="claims && claims.length" class="claim-list" role="list">
      <li v-for="(claim, idx) in claims" :key="claim.id || idx" class="claim-item" role="listitem">
        <p class="claim-text">{{ claim.text }}</p>
        <ul v-if="claim.evidenceRefs && claim.evidenceRefs.length" class="claim-refs" aria-label="证据引用">
          <li v-for="(ref, refIdx) in claim.evidenceRefs" :key="refIdx">
            <button
              type="button"
              :class="['citation-ref', { highlighted: highlightedRef === ref }]"
              :data-testid="`citation-ref-${allRefs.indexOf(ref)}`"
              @click="selectRef(ref)"
            >{{ ref }}</button>
          </li>
        </ul>
      </li>
    </ul>

    <p v-else class="citation-empty" role="status">暂无引用</p>
  </section>
</template>

<style scoped>
.agent-citation-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.citation-header h3 {
  margin: 0;
  font-size:var(--s4j-text-md);
  font-weight: 700;
  color: var(--s4j-text-primary);
}
.claim-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.claim-item {
  padding: 8px 10px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-control);
  background: color-mix(in srgb, var(--s4j-surface) 50%, transparent);
}
.claim-text {
  margin: 0 0 4px;
  font-size:var(--s4j-text-base);
  color: var(--s4j-text-primary);
  word-break: break-word;
}
.claim-refs {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.citation-ref {
  text-align: left;
  padding: 3px 8px;
  border: 1px solid color-mix(in srgb, var(--s4j-accent) 30%, transparent);
  border-radius: var(--s4j-radius-control);
  background: var(--s4j-accent-bg);
  color: var(--s4j-accent-soft);
  font-size:var(--s4j-text-sm);
  cursor: pointer;
  word-break: break-all;
}
.citation-ref:hover,
.citation-ref:focus-visible {
  background: color-mix(in srgb, var(--s4j-accent) 18%, transparent);
  outline: none;
}
.citation-ref.highlighted { border-color: var(--s4j-accent); box-shadow: var(--s4j-focus-ring); }
.citation-empty {
  margin: 0;
  padding: 12px;
  text-align: center;
  color: var(--s4j-text-secondary);
  font-size:var(--s4j-text-base);
  border: 1px dashed var(--s4j-border);
  border-radius: var(--s4j-radius-control);
}
</style>
