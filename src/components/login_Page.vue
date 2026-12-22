<template>
  <div class="login-shell">
    <div class="login-grid" aria-hidden="true"></div>
    <button type="button" class="login-theme-toggle" :aria-label="`切换到${theme === 'dark' ? '亮色' : '暗色'}主题`" @click="toggleTheme">
      <AppInlineIcon :name="theme === 'dark' ? 'moon' : 'sun'" class="login-theme-toggle__icon" />
      <span>{{ theme === 'dark' ? '暗色' : '亮色' }}</span>
    </button>
    <section v-if="!showRecovery" class="login-card" aria-labelledby="login-title">
      <div class="login-brand">
        <!-- 品牌主视觉：仪表刻度量规意象（纯 SVG，信号橙单色标 + 等宽字排版） -->
        <div class="brand-logo" aria-hidden="true">
          <svg viewBox="0 0 56 56" class="brand-gauge">
            <circle cx="28" cy="28" r="24" class="gauge-ring" />
            <circle cx="28" cy="28" r="24" class="gauge-ticks" />
            <line x1="28" y1="28" x2="41.5" y2="14.5" class="gauge-needle" />
            <circle cx="28" cy="28" r="3" class="gauge-pivot" />
          </svg>
          <span class="brand-wordmark">S4J</span>
        </div>
        <div>
          <h1 id="login-title">层链化工事故系统</h1>
          <p>本机安全分析工作台</p>
        </div>
      </div>

      <p class="login-desc">用于事故检索、致因溯源、风险预测与安全场景研判。</p>

      <form class="login-form" @submit.prevent="handleLogin">
        <S4jFormField label="用户名" label-for="login-username">
          <input
            id="login-username"
            v-model="form.userName"
            class="login-control"
            name="username"
            type="text"
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
            placeholder="请输入本机账号"
            :disabled="logining"
          />
        </S4jFormField>

        <S4jFormField label="密码" label-for="login-password">
          <input
            id="login-password"
            v-model="form.password"
            class="login-control"
            name="password"
            type="password"
            autocomplete="current-password"
            placeholder="请输入账号密码"
            :disabled="logining"
          />
        </S4jFormField>

        <p class="login-status">账号权限由服务端分配，登录页不能选择或提升角色。</p>
        <p v-if="errorMessage" class="login-error" role="alert">{{ errorMessage }}</p>

        <div class="login-actions">
          <S4jButton class="primary-action" variant="primary" type="submit" :loading="logining">
            {{ logining ? '正在验证账号…' : '登录工作台' }}
          </S4jButton>
          <S4jButton class="secondary-action" variant="ghost" :disabled="logining" @click="resetForm">清空</S4jButton>
        </div>
      </form>

      <div class="login-help">
        <strong>首次使用</strong>
        <span>管理员账号需在本机终端初始化，网页不提供匿名注册。</span>
        <code>npm run auth:create-admin -- --username admin</code>
        <span>登录后建议在「修改密码」中设置安全问题，便于日后自助找回。</span>
      </div>

      <button class="forgot-link" type="button" @click="showRecovery = true">忘记密码？</button>
    </section>

    <ForgotPasswordPanel v-if="showRecovery" @cancel="showRecovery = false" />
  </div>
</template>

<script setup>
import { reactive, ref } from 'vue'

import { useAccount } from '@/stores/account'
import { useTheme } from '@/composables/useTheme'
import AppInlineIcon from '@/components/AppInlineIcon.vue'
import ForgotPasswordPanel from '@/components/auth/ForgotPasswordPanel.vue'
import S4jFormField from '@/components/ui/S4jFormField.vue'
import S4jButton from '@/components/ui/S4jButton.vue'

const account = useAccount()
const { theme, toggleTheme } = useTheme()
const logining = ref(false)
const showRecovery = ref(false)
const errorMessage = ref(account.bootstrapError || '')
const form = reactive({ userName: '', password: '' })

function resetForm() {
  form.userName = ''
  form.password = ''
  errorMessage.value = ''
}

async function handleLogin() {
  errorMessage.value = ''
  if (!form.userName.trim() || !form.password) {
    errorMessage.value = '请输入用户名和密码。'
    return
  }
  logining.value = true
  try {
    await account.login({
      username: form.userName.trim(),
      password: form.password
    })
  } catch (error) {
    errorMessage.value = error?.message || '登录失败，请检查本机服务状态。'
  } finally {
    logining.value = false
  }
}
</script>

<style scoped>
.login-shell {
  position: relative;
  min-height: 100dvh;
  display: grid;
  place-items: center;
  overflow: hidden;
  padding: 24px;
  color: var(--s4j-text-primary);
  background:
    radial-gradient(circle at 18% 14%, var(--s4j-accent-bg), transparent 34%),
    var(--s4j-bg);
}

.login-grid {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image:
    linear-gradient(var(--s4j-surface-overlay) 1px, transparent 1px),
    linear-gradient(90deg, var(--s4j-surface-overlay) 1px, transparent 1px);
  background-size: 48px 48px;
}

/* 主题切换：右上角胶囊按钮，与工作台 Header 同源 */
.login-theme-toggle {
  position: absolute;
  top: 16px;
  right: 16px;
  z-index: 2;
  min-height: 40px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--s4j-border);
  border-radius: 999px;
  padding: 0 12px;
  background: var(--s4j-surface-overlay-strong);
  color: var(--s4j-text-secondary);
  font-size:var(--s4j-text-base);
  cursor: pointer;
  white-space: nowrap;
  transition: color var(--s4j-duration-fast) var(--s4j-ease-expo), border-color var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.login-theme-toggle:hover { color: var(--s4j-text-primary); border-color: var(--s4j-border-hover); }
.login-theme-toggle:focus-visible { outline: none; box-shadow: var(--s4j-focus-ring); }
.login-theme-toggle__icon { width: 15px; height: 15px; color: var(--s4j-accent); }

.login-card {
  position: relative;
  z-index: 1;
  width: min(480px, 100%);
  max-height: calc(100dvh - 48px);
  overflow: auto;
  padding: clamp(24px, 5vw, 36px);
  border: 1px solid var(--s4j-border-hover);
  border-radius: var(--s4j-radius-panel);
  background: color-mix(in srgb, var(--s4j-surface) 96%, transparent);
  box-shadow: var(--s4j-shadow-panel), inset 0 1px 0 var(--s4j-highlight-line);
}

/* 品牌区：量规意象 + 等宽字排版 */
.login-brand { display: flex; align-items: center; gap: 14px; }
.brand-logo { flex: 0 0 auto; display: grid; justify-items: center; gap: 3px; }
.brand-gauge { width: 48px; height: 48px; }
.gauge-ring { fill: none; stroke: var(--s4j-border-strong); stroke-width: 2; }
.gauge-ticks { fill: none; stroke: var(--s4j-accent); stroke-width: 4; stroke-dasharray: 1.5px 11px; opacity: 0.85; }
.gauge-needle { stroke: var(--s4j-accent); stroke-width: 2.5; stroke-linecap: round; }
.gauge-pivot { fill: var(--s4j-accent); }
.brand-wordmark { font-family: var(--s4j-font-mono); font-size:var(--s4j-text-xs); font-weight: var(--s4j-font-weight-bold); letter-spacing: 0.18em; color: var(--s4j-instrument-label); }
.login-brand h1 { margin: 0; color: var(--s4j-text-primary); font-size: clamp(20px, 4vw, 25px); font-weight: var(--s4j-font-weight-heavy); letter-spacing: -0.01em; line-height: 1.3; }
.login-brand p { margin: 4px 0 0; color: var(--s4j-text-secondary); font-size:var(--s4j-text-md); }
.login-desc { margin: 18px 0 24px; color: var(--s4j-text-soft); font-size:var(--s4j-text-md); line-height: var(--s4j-leading-relaxed); }

.login-form { display: grid; gap: 18px; }
/* 登录输入：48px 高触控目标（覆盖 S4jFormField 命名空间的默认 40px） */
.login-form .login-control { min-height: 48px; font-size:var(--s4j-text-lg); }
.login-control:disabled { cursor: wait; opacity: 0.76; }

.login-status,.login-error { margin: 0; padding: 12px 14px; border-radius: var(--s4j-radius-card); font-size:var(--s4j-text-base); line-height: 1.6; }
.login-status { border: 1px solid var(--s4j-border); color: var(--s4j-text-secondary); background: var(--s4j-surface-overlay); }
.login-error { border: 1px solid color-mix(in srgb, var(--s4j-danger) 50%, transparent); color: var(--risk-high); background: color-mix(in srgb, var(--s4j-danger) 10%, transparent); }
.login-actions { display: grid; grid-template-columns: 1.45fr 1fr; gap: 10px; }

.login-help { display: grid; gap: 6px; margin-top: 22px; padding-top: 18px; border-top: 1px solid var(--s4j-border-strong); color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); line-height: 1.55; }
.login-help strong { color: var(--s4j-text-primary); }
.login-help code { overflow-wrap: anywhere; padding: 8px 10px; border-radius: var(--s4j-radius-control); border: 1px solid var(--s4j-border); color: var(--s4j-accent-soft); background: var(--s4j-surface-muted); font-family: var(--s4j-font-mono); font-size:var(--s4j-text-sm); }

.forgot-link {
  margin-top: 16px;
  width: 100%;
  background: transparent;
  border: 0;
  color: var(--s4j-text-secondary);
  font: inherit;
  font-size:var(--s4j-text-md);
  text-decoration: underline;
  cursor: pointer;
}
.forgot-link:hover { color: var(--s4j-accent); }
.forgot-link:focus-visible { outline: none; box-shadow: var(--s4j-focus-ring); border-radius: var(--s4j-radius-control); }

@media (max-width: 720px) {
  .login-shell { padding: 12px; }
  .login-card { max-height: calc(100dvh - 24px); }
  .login-actions { grid-template-columns: 1fr; }
}
</style>
