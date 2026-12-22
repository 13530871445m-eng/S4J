<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useAgentChat } from '@/stores/agentChat'
import { notifyError, notifyInfo, notifySuccess } from '@/services/notify.js'
import { parseAccidentCitation } from '@/utils/citationRef.js'
import S4jConfirmDialog from '@/components/ui/S4jConfirmDialog.vue'
import AgentSessionList from './AgentSessionList.vue'
import AgentConversation from './AgentConversation.vue'
import AgentComposer from './AgentComposer.vue'
import AgentRunTimeline from './AgentRunTimeline.vue'
import AgentCitationPanel from './AgentCitationPanel.vue'
import AgentTrustPanel from './AgentTrustPanel.vue'
import AgentArtifactCard from './AgentArtifactCard.vue'
import AgentConfirmationDialog from './AgentConfirmationDialog.vue'

const emit = defineEmits(['open-accident'])
const store = useAgentChat()
const sessionsCollapsed = ref(false)
const evidenceCollapsed = ref(false)
const highlightedRef = ref('')
const composerPrefill = ref(null)
const messages = computed(() => store.messagesBySession[store.activeSessionId] || [])
const activeRun = computed(() => store.runsById[store.activeRunId] || null)
const composerDisabled = computed(() => store.loading)
const pendingConfirmation = computed(() => store.confirmations[0] || null)
const pendingSession = ref(null)

function askRemoveSession(session) {
  pendingSession.value = session
}

async function confirmRemoveSession() {
  const session = pendingSession.value
  pendingSession.value = null
  if (!session) return
  const previousError = store.error
  await store.removeSession(session.id)
  if (store.error && store.error !== previousError) notifyError(store.error)
  else notifySuccess('会话已删除')
}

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

function handleCitationSelect(reference) {
  const accidentId = parseAccidentCitation(reference)
  highlightedRef.value = String(reference || '')
  if (accidentId) {
    emit('open-accident', accidentId)
    notifyInfo(`已打开事故 ${accidentId}`)
    return
  }
  notifyInfo('该引用未对应单条事故，已在证据面板中标出')
}

function sessionTitleFromText(text) {
  const title = String(text || '').trim().replace(/\s+/g, ' ').slice(0, 24)
  return title || '新会话'
}

async function ensureActiveSession(title) {
  if (store.activeSessionId) return store.activeSessionId
  const session = await store.newSession({ title: title || '新会话' })
  return session?.id || null
}

async function usePrompt(text) {
  const ready = await ensureActiveSession(sessionTitleFromText(text))
  if (!ready) return
  composerPrefill.value = { id: Date.now(), text }
}

async function submitComposer(text) {
  const ready = await ensureActiveSession(sessionTitleFromText(text))
  if (!ready) return
  await store.sendMessage({ text })
}

function dismissOverlay() {
  // Modal requires explicit accept/reject — overlay click is a no-op
}

onMounted(() => store.loadSessions())
onUnmounted(() => store.closeSubscription())
</script>

<template>
  <div :class="['agent-workspace', { 'sessions-collapsed': sessionsCollapsed, 'evidence-collapsed': evidenceCollapsed }]" role="region" aria-label="Agent 副驾工作区">
    <aside class="agent-session-panel" aria-label="会话侧栏">
      <button type="button" class="panel-toggle" :class="{ 'panel-toggle--rail': sessionsCollapsed }" :aria-expanded="!sessionsCollapsed" @click="sessionsCollapsed = !sessionsCollapsed">{{ sessionsCollapsed ? '展开会话' : '收起会话' }}</button>
      <AgentSessionList
        v-show="!sessionsCollapsed"
        :sessions="store.sessions"
        :active-id="store.activeSessionId"
        @select="store.openSession"
        @create="store.newSession({ title: '新会话' })"
        @remove="askRemoveSession"
      />
    </aside>

    <section class="agent-conversation-panel" aria-label="对话与输入">
      <AgentConversation :messages="messages" :active-run="activeRun" @select-citation="handleCitationSelect" @use-prompt="usePrompt" />
      <AgentComposer
        :disabled="composerDisabled"
        :running="!!store.activeRunId"
        :prefill="composerPrefill"
        @submit="submitComposer"
        @cancel="store.cancelRun()"
      />
    </section>

    <aside class="agent-evidence-panel" aria-label="证据与运行面板">
      <button type="button" class="panel-toggle" :class="{ 'panel-toggle--rail': evidenceCollapsed }" :aria-expanded="!evidenceCollapsed" @click="evidenceCollapsed = !evidenceCollapsed">{{ evidenceCollapsed ? '展开证据' : '收起证据' }}</button>
      <div v-if="evidenceCollapsed" class="evidence-collapsed-note">证据栏已收起</div>
      <div v-else-if="!evidenceRun" class="evidence-empty">
        <p>工具时间线、引用与信任评估将在运行开始后显示。</p>
      </div>
      <div v-else class="evidence-content">
        <AgentRunTimeline :run="evidenceRun" />
        <AgentCitationPanel
          :claims="evidenceClaims"
          :highlighted-ref="highlightedRef"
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

    <S4jConfirmDialog
      :open="Boolean(pendingSession)"
      title="删除会话"
      :message="pendingSession ? `将删除会话「${pendingSession.title || '未命名会话'}」及其对话记录。` : ''"
      confirm-text="删除"
      cancel-text="取消"
      danger
      @confirm="confirmRemoveSession"
      @cancel="pendingSession = null"
    />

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
  grid-template-columns: 240px minmax(0, 1fr) 320px;
  gap: 0;
  height: 100%;
  min-height: 0;
  color: var(--s4j-text-primary);
  background: var(--s4j-bg);
}
.agent-workspace.sessions-collapsed { grid-template-columns: 44px minmax(0, 1fr) 320px; }
.agent-workspace.evidence-collapsed { grid-template-columns: 240px minmax(0, 1fr) 44px; }
.agent-workspace.sessions-collapsed.evidence-collapsed { grid-template-columns: 44px minmax(0, 1fr) 44px; }
.panel-toggle {
  min-height: 40px;
  width: 100%;
  padding: 0 10px;
  border: 0;
  border-bottom: 1px solid var(--s4j-border);
  background: var(--s4j-surface-card);
  color: var(--s4j-text-secondary);
  font-size: var(--s4j-text-sm);
  font-weight: var(--s4j-font-weight-medium);
  cursor: pointer;
  transition: color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.panel-toggle:hover { color: var(--s4j-text-primary); background: var(--s4j-surface-hover); }
.panel-toggle--rail { writing-mode: vertical-rl; min-height: 112px; padding: 12px 0; letter-spacing: 0.08em; line-height: 1; white-space: nowrap; }
.agent-workspace.evidence-collapsed .agent-evidence-panel { padding: 0; overflow: hidden; }
.evidence-collapsed-note { padding: 8px 4px; color: var(--s4j-text-muted); font-size: var(--s4j-text-sm); writing-mode: vertical-rl; }
.agent-session-panel {
  min-height: 0;
  height: 100%;
  overflow: hidden;
  background: var(--s4j-surface-muted);
}
.agent-conversation-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  border-left: 1px solid var(--s4j-border);
  border-right: 1px solid var(--s4j-border);
  background: var(--s4j-bg);
}
.agent-evidence-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  padding: 16px;
  overflow-y: auto;
  background: var(--s4j-surface-muted);
}
.evidence-empty {
  margin: auto;
  padding: 18px 16px;
  border: 1px dashed var(--s4j-border-strong);
  border-radius: var(--s4j-radius-card);
  background: var(--s4j-surface-card);
  text-align: center;
  color: var(--s4j-text-secondary);
  font-size: var(--s4j-text-base);
}
.evidence-content {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.evidence-artifacts h3 {
  margin: 0 0 8px;
  font-size:var(--s4j-text-md);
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
  border-radius: var(--s4j-radius-control);
  background: color-mix(in srgb, var(--risk-extreme) 12%, transparent);
  color: var(--risk-high);
  font-size:var(--s4j-text-base);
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
