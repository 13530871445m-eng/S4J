<script setup>
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref } from 'vue'
import { useAccount } from '@/stores/account'
import { useTheme } from '@/composables/useTheme'
import S4jToastHost from './components/ui/S4jToastHost.vue'

// 阶段 0：应用级初始化主题（同步 <html data-theme>，后续 Header 开关共用同一真源）
useTheme()

const loadWorkbenchPage = () => import('./views/WorkbenchPage.vue')
const LoginPage = defineAsyncComponent(() => import('./components/login_Page.vue'))
const ChangePasswordPanel = defineAsyncComponent(() => import('./components/auth/ChangePasswordPanel.vue'))
const WorkbenchPage = defineAsyncComponent(loadWorkbenchPage)
const UiGalleryPage = defineAsyncComponent(() => import('./views/UiGalleryPage.vue'))

const account = useAccount()
const isAuthenticated = computed(() => account.isAuthenticated)
const bootstrapped = computed(() => account.bootstrapped)

// 5.3：#/ui-gallery 组件示例页（免登录，仅本地设计基准用途）
const showGallery = ref(typeof window !== 'undefined' && window.location.hash === '#/ui-gallery')

function startSessionBootstrap() {
  if (showGallery.value) return
  // 并行预加载 WorkbenchPage 代码块与会话恢复，消除 auth -> chunk 串行瀑布
  loadWorkbenchPage().catch(() => {})
  if (!account.bootstrapped && !account.bootstrapPending) {
    account.bootstrap()
  }
}

function syncGalleryRoute() {
  showGallery.value = typeof window !== 'undefined' && window.location.hash === '#/ui-gallery'
  if (!showGallery.value) startSessionBootstrap()
}

// 在 setup 阶段即刻启动会话引导与工作台预拉取，不必等待首帧 onMounted
startSessionBootstrap()

onMounted(() => {
  window.addEventListener('hashchange', syncGalleryRoute)
})
onUnmounted(() => {
  window.removeEventListener('hashchange', syncGalleryRoute)
})
</script>
<template>
  <S4jToastHost />
  <main class="app-shell">
    <UiGalleryPage v-if="showGallery" />
    <section v-else-if="!bootstrapped" class="session-boot" role="status" aria-live="polite">
      <div class="session-boot__card">
        <div class="session-boot__emblem" aria-hidden="true">
          <svg viewBox="0 0 56 56" class="session-boot__gauge">
            <circle cx="28" cy="28" r="24" class="gauge-ring" />
            <circle cx="28" cy="28" r="24" class="gauge-ticks" />
            <line x1="28" y1="28" x2="41.5" y2="14.5" class="gauge-needle" />
            <circle cx="28" cy="28" r="3" class="gauge-pivot" />
          </svg>
        </div>
        <span class="session-boot__kicker">S4J · v2.1</span>
        <h1>正在恢复本机会话</h1>
        <p>正在确认账号状态与服务端权限，请稍候。</p>
        <div class="session-boot__bar" aria-hidden="true"><i /></div>
      </div>
    </section>
    <LoginPage v-else-if="!isAuthenticated" />
    <ChangePasswordPanel v-else-if="account.mustChangePassword" />
    <WorkbenchPage v-else />
  </main>
</template>

<style scoped>
.app-shell {
  min-height: 100vh;
}

.session-boot {
  min-height: 100vh;
  display: grid;
  place-content: center;
  padding: 32px;
  color: var(--s4j-text-primary);
  text-align: center;
  background:
    radial-gradient(circle at 50% 32%, var(--s4j-accent-bg), transparent 46%),
    var(--s4j-bg);
}

.session-boot__card {
  width: min(380px, 100%);
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 32px 28px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-panel);
  background: var(--s4j-surface-card);
  box-shadow: var(--s4j-shadow-panel), inset 0 1px 0 var(--s4j-highlight-line);
}

.session-boot__emblem {
  width: 60px;
  height: 60px;
  display: grid;
  place-items: center;
  border: 1px solid var(--s4j-accent-border);
  border-radius: 16px;
  background: var(--s4j-accent-bg);
  margin-bottom: 4px;
}

.session-boot__gauge { width: 42px; height: 42px; }
.gauge-ring { fill: none; stroke: var(--s4j-border-strong); stroke-width: 2; }
.gauge-ticks { fill: none; stroke: var(--s4j-accent); stroke-width: 3.5; stroke-dasharray: 1.5px 10.5px; opacity: 0.9; transform-origin: 28px 28px; animation: session-spin 6s linear infinite; }
.gauge-needle { stroke: var(--s4j-accent); stroke-width: 2.5; stroke-linecap: round; }
.gauge-pivot { fill: var(--s4j-accent); }

.session-boot__kicker {
  color: var(--s4j-accent);
  font-family: var(--s4j-font-mono);
  font-size: var(--s4j-text-xs);
  font-weight: var(--s4j-font-weight-bold);
  letter-spacing: 0.16em;
}

.session-boot h1 {
  margin: 0;
  font-size: clamp(20px, 2.4vw, 24px);
  line-height: 1.3;
  letter-spacing: -0.01em;
}

.session-boot p {
  margin: 0;
  color: var(--s4j-text-secondary);
  font-size: var(--s4j-text-base);
}

.session-boot__bar {
  width: 100%;
  height: 4px;
  margin-top: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--s4j-surface-overlay-strong);
}

.session-boot__bar i {
  display: block;
  width: 42%;
  height: 100%;
  border-radius: inherit;
  background: var(--s4j-accent);
  animation: session-bar 1.35s var(--s4j-ease-expo) infinite;
}

@keyframes session-spin {
  to { transform: rotate(360deg); }
}

@keyframes session-bar {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(260%); }
}
</style>
