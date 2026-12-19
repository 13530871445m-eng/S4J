<script setup>
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref } from 'vue'
import { useAccount } from '@/stores/account'
import { useTheme } from '@/composables/useTheme'
import LoginPage from './components/login_Page.vue'
import ChangePasswordPanel from './components/auth/ChangePasswordPanel.vue'
import S4jToastHost from './components/ui/S4jToastHost.vue'

// 阶段 0：应用级初始化主题（同步 <html data-theme>，后续 Header 开关共用同一真源）
useTheme()

const WorkbenchPage = defineAsyncComponent(() => import('./views/WorkbenchPage.vue'))
const UiGalleryPage = defineAsyncComponent(() => import('./views/UiGalleryPage.vue'))

const account = useAccount()
const isAuthenticated = computed(() => account.isAuthenticated)
const bootstrapped = computed(() => account.bootstrapped)

// 5.3：#/ui-gallery 组件示例页（免登录，仅本地设计基准用途）
const showGallery = ref(typeof window !== 'undefined' && window.location.hash === '#/ui-gallery')
function syncGalleryRoute() {
  showGallery.value = typeof window !== 'undefined' && window.location.hash === '#/ui-gallery'
  // 从示例页返回时才需要会话引导
  if (!showGallery.value && !account.bootstrapped) account.bootstrap()
}

onMounted(() => {
  window.addEventListener('hashchange', syncGalleryRoute)
  if (!showGallery.value) account.bootstrap()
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
      <div class="session-boot__spinner" aria-hidden="true"></div>
      <h1>正在恢复本机会话</h1>
      <p>正在确认账号状态与服务端权限，请稍候。</p>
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
  justify-items: center;
  gap: 12px;
  padding: 32px;
  color: var(--s4j-text-primary);
  text-align: center;
  background: var(--s4j-bg);
}

.session-boot h1 {
  margin: 0;
  font-size: clamp(22px, 3vw, 30px);
  line-height: 1.25;
}

.session-boot p {
  margin: 0;
  color: var(--s4j-text-secondary);
  font-size:var(--s4j-text-md);
}

.session-boot__spinner {
  width: 42px;
  height: 42px;
  border: 4px solid var(--s4j-accent-bg);
  border-top-color: var(--s4j-accent);
  border-radius: 50%;
  animation: session-spin 0.9s linear infinite;
}

@keyframes session-spin {
  to { transform: rotate(360deg); }
}
</style>
