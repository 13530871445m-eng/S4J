<script setup>
import { computed, onMounted, onUnmounted } from 'vue'
import { useAgentChat } from '@/stores/agentChat'
import AgentSessionList from './AgentSessionList.vue'
import AgentConversation from './AgentConversation.vue'
import AgentComposer from './AgentComposer.vue'
import AgentRunTimeline from './AgentRunTimeline.vue'
import AgentCitationPanel from './AgentCitationPanel.vue'
import AgentTrustPanel from './AgentTrustPanel.vue'
import AgentArtifactCard from './AgentArtifactCard.vue'
import AgentConfirmationDialog from './AgentConfirmationDialog.vue'

const store = useAgentChat()
const messages = computed(() => store.messagesBySession[store.activeSessionId] || [])
const activeRun = computed(() => store.runsById[store.activeRunId] || null)
const composerDisabled = computed(() => !store.activeSessionId || store.loading)
const pendingConfirmation = computed(() => store.confirmations[0] || null)

const lastAssistantRun = computed(() => {
  const msgs = messages.value
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].role === 'assistant' && msgs[i].runId) {
      return store.runsById[msgs[i].runId] || null
    }
  }
  return null
})

const evidenceRun = computed(() => activeRun.value || lastAssistantRun.value)
const evidenceClaims = computed(() => evidenceRun.value?.claims || [])
const evidenceTrust = computed(() => evidenceRun.value?.trustAssessment || null)
const evidenceArtifacts = computed(() => evidenceRun.value?.artifacts || [])

function handleCitationSelect(ref) {
  // Placeholder for citation navigation — Phase 3 will deep-link to accident evidence
  console.info('[agent] citation selected:', ref)
}

function dismissOverlay() {
  // Modal requires explicit accept/reject — overlay click is a no-op
}

onMounted(() => store.loadSessions())
onUnmounted(() => store.closeSubscription())
</script>

<template>
  <div class="agent-workspace" role="region" aria-label="Agent 副驾工作区">
    <aside class="agent-session-panel" aria-label="会话侧栏">
      <AgentSessionList
        :sessions="store.sessions"
        :active-id="store.activeSessionId"
        @select="store.openSession"
        @create="store.newSession({ title: '新会话' })"
      />
    </aside>

    <section class="agent-conversation-panel" aria-label="对话与输入">
      <AgentConversation :messages="messages" :active-run="activeRun" />
      <AgentComposer
        :disabled="composerDisabled"
        :running="!!store.activeRunId"
        @submit="store.sendMessage({ text: $event })"
        @cancel="store.cancelRun()"
      />
    </section>

    <aside class="agent-evidence-panel" aria-label="证据与运行面板">
      <div v-if="!evidenceRun" class="evidence-empty">
        <p>工具时间线、引用与信任评估将在运行开始后显示。</p>
      </div>
      <div v-else class="evidence-content">
        <AgentRunTimeline :run="evidenceRun" />
        <AgentCitationPanel
          :claims="evidenceClaims"
          @select="handleCitationSelect"
        />
        <AgentTrustPanel v-if="evidenceTrust" :trust="evidenceTrust" />
        <section v-if="evidenceArtifacts.length" class="evidence-artifacts" aria-label="制品列表">
          <h3>制品</h3>
          <AgentArtifactCard
            v-for="artifact in evidenceArtifacts"
            :key="artifact.id"
            :artifact="artifact"
          />
        </section>
      </div>
    </aside>

    <div v-if="store.error" class="agent-error" role="alert">
      {{ store.error }}
    </div>

    <div v-if="pendingConfirmation" class="confirmation-overlay" @click.self="dismissOverlay">
      <AgentConfirmationDialog
        :confirmation="pendingConfirmation"
        @accept="store.respondToConfirmation($event, true)"
        @reject="store.respondToConfirmation($event, false)"
      />
    </div>
  </div>
</template>

<style scoped>
.agent-workspace {
  position: relative;
  display: grid;
  grid-template-columns: 240px 1fr 320px;
  gap: 0;
  height: 100%;
  min-height: 0;
  color: var(--s4j-text-primary);
  background: var(--s4j-bg);
}
.agent-session-panel {
  min-height: 0;
  height: 100%;
  overflow: hidden;
}
.agent-conversation-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  border-left: 1px solid var(--s4j-border);
  border-right: 1px solid var(--s4j-border);
}
.agent-evidence-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  padding: 16px;
  overflow-y: auto;
  background: color-mix(in srgb, var(--s4j-surface-muted) 50%, transparent);
}
.evidence-empty {
  margin: auto;
  text-align: center;
  color: var(--s4j-text-secondary);
  font-size: 13px;
}
.evidence-content {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.evidence-artifacts h3 {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 700;
  color: var(--s4j-text-primary);
}
.evidence-artifacts {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.agent-error {
  position: absolute;
  left: 50%;
  bottom: 80px;
  transform: translateX(-50%);
  max-width: 480px;
  padding: 10px 14px;
  border: 1px solid color-mix(in srgb, var(--risk-extreme) 40%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--risk-extreme) 12%, transparent);
  color: var(--risk-high);
  font-size: 13px;
}
.confirmation-overlay {
  position: absolute;
  inset: 0;
  z-index: var(--z-index-modal, 100);
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--s4j-bg) 70%, transparent);
  padding: 24px;
}
.confirmation-overlay > :deep(.agent-confirmation-dialog) {
  max-width: 480px;
  width: 100%;
}

@media (max-width: 1080px) {
  .agent-workspace {
    grid-template-columns: 200px 1fr;
    grid-template-rows: 1fr auto;
  }
  .agent-evidence-panel {
    grid-column: 1 / -1;
    grid-row: 2;
    border-top: 1px solid var(--s4j-border);
    max-height: 240px;
  }
}
</style>
