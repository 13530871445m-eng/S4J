<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import SafeMarkdown from './SafeMarkdown.vue'

const promptCards = [
  { title: '设备致因', text: '按设备归纳高风险事故致因' },
  { title: '六层证据', text: '复盘某事故的六层 AcciMap 证据' },
  { title: '屏障对比', text: '比较两类化工事故屏障薄弱点' }
]

const props = defineProps({
  messages: { type: Array, default: () => [] },
  activeRun: { type: Object, default: null }
})

const emit = defineEmits(['select-citation', 'use-prompt'])

const scrollContainer = ref(null)

const hasContent = computed(() =>
  props.messages.length > 0 || Boolean(props.activeRun)
)

const streamingAnswer = computed(() => {
  const run = props.activeRun
  if (!run) return ''
  if (run.status === 'completed' || run.status === 'failed' || run.status === 'cancelled') return ''
  return run.answer || ''
})

const planSummary = computed(() => props.activeRun?.planSummary || '')

function messageText(message) {
  if (!message) return ''
  const content = message.content || {}
  if (message.role === 'assistant') return content.answer || ''
  return content.text || ''
}

function isUser(message) {
  return message?.role === 'user'
}

function citationRefs(message) {
  const claims = message?.content?.claims || []
  const refs = []
  for (const claim of claims) {
    const evidenceRefs = claim.evidenceRefs || []
    for (const ref of evidenceRefs) {
      if (!refs.includes(ref)) refs.push(ref)
    }
  }
  return refs
}

function selectCitation(ref) {
  emit('select-citation', ref)
}

watch(
  () => [props.messages.length, props.activeRun?.answer, props.activeRun?.status],
  async () => {
    await nextTick()
    const el = scrollContainer.value
    if (el) el.scrollTop = el.scrollHeight
  },
  { flush: 'post' }
)
</script>

<template>
  <div class="agent-conversation" role="region" aria-label="Agent 对话区">
    <div ref="scrollContainer" class="conversation-scroll">
      <div v-if="!hasContent" class="conversation-empty" role="status">
        <p>向 Agent 提出安全分析问题，例如「分析事故 28 的直接原因」。</p>
        <div class="prompt-grid">
          <button
            v-for="card in promptCards"
            :key="card.title"
            type="button"
            class="prompt-card"
            @click="emit('use-prompt', card.text)"
          >
            <strong>{{ card.title }}</strong>
            <span>{{ card.text }}</span>
          </button>
        </div>
      </div>

      <ol v-else class="message-list" role="list">
        <li
          v-for="message in messages"
          :key="message.id"
          :class="['message-item', isUser(message) ? 'user' : 'assistant']"
        >
          <div class="message-role" aria-hidden="true">
            {{ isUser(message) ? '你' : 'Agent' }}
          </div>
          <div class="message-body">
            <p v-if="isUser(message)" class="message-text">{{ messageText(message) }}</p>
            <SafeMarkdown v-else class="message-text" :source="messageText(message)" />
            <ul
              v-if="!isUser(message) && citationRefs(message).length"
              class="citation-list"
              aria-label="引用来源"
            >
              <li v-for="ref in citationRefs(message)" :key="ref">
                <button
                  type="button"
                  class="citation-link"
                  @click="selectCitation(ref)"
                >{{ ref }}</button>
              </li>
            </ul>
          </div>
        </li>
      </ol>

      <section
        v-if="activeRun"
        class="active-run"
        :aria-label="`运行 ${activeRun.id} 状态`"
      >
        <div class="run-status">
          <span class="run-status-label">状态</span>
          <span class="run-status-value">{{ activeRun.status }}</span>
        </div>
        <p v-if="planSummary" class="run-plan">{{ planSummary }}</p>
        <div v-if="streamingAnswer" class="run-streaming">
          <SafeMarkdown :source="streamingAnswer" />
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.agent-conversation {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}
.conversation-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.conversation-empty {
  margin: auto;
  display: grid;
  gap: 14px;
  max-width: 640px;
  text-align: center;
  color: var(--s4j-text-secondary);
  font-size:var(--s4j-text-md);
}
.prompt-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; text-align: left; }
.prompt-card { min-height: 72px; display: grid; gap: 4px; padding: 10px 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-card); background: var(--s4j-surface-overlay); color: inherit; cursor: pointer; }
.prompt-card strong { color: var(--s4j-text-primary); font-size: var(--s4j-text-md); }
.prompt-card span { color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); line-height: 1.45; }
.prompt-card:hover, .prompt-card:focus-visible { border-color: color-mix(in srgb, var(--s4j-accent) 50%, transparent); outline: none; }
@media (max-width: 720px) { .prompt-grid { grid-template-columns: 1fr; } }
.message-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.message-item {
  display: flex;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--s4j-radius-control);
  border: 1px solid var(--s4j-border);
}
.message-item.user {
  background: color-mix(in srgb, var(--s4j-accent) 10%, transparent);
}
.message-item.assistant {
  background: color-mix(in srgb, var(--s4j-surface) 60%, transparent);
}
.message-role {
  flex: 0 0 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: color-mix(in srgb, var(--s4j-accent) 18%, transparent);
  color: var(--s4j-accent-soft);
  font-size:var(--s4j-text-sm);
  font-weight: 700;
}
.message-item.user .message-role {
  background: color-mix(in srgb, var(--s4j-accent) 22%, transparent);
  color: var(--s4j-text-soft);
}
.message-body {
  flex: 1;
  min-width: 0;
}
.message-text {
  margin: 0;
  word-break: break-word;
  color: var(--s4j-text-primary);
  font-size:var(--s4j-text-md);
  line-height: 1.6;
}
.message-item.user .message-text {
  white-space: pre-wrap;
}
.citation-list {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.citation-link {
  padding: 2px 8px;
  border: 1px solid color-mix(in srgb, var(--s4j-accent) 30%, transparent);
  border-radius: var(--s4j-radius-control);
  background: var(--s4j-accent-bg);
  color: var(--s4j-accent-soft);
  font-size:var(--s4j-text-sm);
  cursor: pointer;
}
.citation-link:hover,
.citation-link:focus-visible {
  background: color-mix(in srgb, var(--s4j-accent) 18%, transparent);
  outline: none;
}
.active-run {
  padding: 12px;
  border: 1px solid color-mix(in srgb, var(--s4j-accent) 25%, transparent);
  border-radius: var(--s4j-radius-control);
  background: color-mix(in srgb, var(--s4j-surface) 70%, transparent);
}
.run-status {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  font-size:var(--s4j-text-sm);
}
.run-status-label {
  color: var(--s4j-text-secondary);
}
.run-status-value {
  padding: 1px 8px;
  border: 1px solid var(--s4j-border);
  border-radius: 999px;
  color: var(--s4j-accent-soft);
}
.run-plan {
  margin: 0 0 8px;
  color: var(--s4j-text-secondary);
  font-size:var(--s4j-text-base);
}
.run-streaming p {
  margin: 0;
  word-break: break-word;
  color: var(--s4j-text-primary);
  font-size:var(--s4j-text-md);
  line-height: 1.6;
}
</style>
