<template>
  <main class="password-page">
    <section class="password-card" aria-labelledby="password-title">
      <span class="password-kicker">首次登录安全检查</span>
      <h1 id="password-title">请先修改初始密码</h1>
      <p>当前账号为 <strong>{{ account.userName }}</strong>。完成改密后旧会话会立即失效，请使用新密码重新登录。</p>

      <form @submit.prevent="submit">
        <label for="current-password">当前密码</label>
        <input id="current-password" v-model="form.currentPassword" type="password" autocomplete="current-password" />

        <label for="new-password">新密码</label>
        <input id="new-password" v-model="form.newPassword" type="password" autocomplete="new-password" />

        <label for="confirm-password">确认新密码</label>
        <input id="confirm-password" v-model="form.confirmPassword" type="password" autocomplete="new-password" />

        <p class="password-rule">至少 10 个字符，不能包含用户名，且需同时包含字母和非字母字符。</p>

        <details class="recovery-setup">
          <summary>设置安全问题（用于忘记密码时自助找回）</summary>
          <label for="recovery-question">安全问题</label>
          <input id="recovery-question" v-model="form.recoveryQuestion" type="text" autocomplete="off" placeholder="例如：我第一只宠物的名字？" />
          <label for="recovery-answer">安全答案</label>
          <input id="recovery-answer" v-model="form.recoveryAnswer" type="text" autocomplete="off" placeholder="答案至少 4 个字符" />
          <p class="password-rule">安全答案会被加密保存，忘记密码时用来验证身份。</p>
        </details>

        <p v-if="errorMessage" class="password-error" role="alert">{{ errorMessage }}</p>

        <div class="password-actions">
          <button type="submit" :disabled="submitting">{{ submitting ? '正在修改…' : '修改密码' }}</button>
          <button type="button" class="secondary" :disabled="submitting" @click="account.logout()">退出当前账号</button>
        </div>
      </form>
    </section>
  </main>
</template>

<script setup>
import { reactive, ref } from 'vue'

import { useAccount } from '@/stores/account'
import { setRecoveryChallenge } from '@/services/authApi'

const account = useAccount()
const submitting = ref(false)
const errorMessage = ref('')
const form = reactive({ currentPassword: '', newPassword: '', confirmPassword: '', recoveryQuestion: '', recoveryAnswer: '' })

async function submit() {
  errorMessage.value = ''
  if (!form.currentPassword || !form.newPassword) {
    errorMessage.value = '请完整填写当前密码和新密码。'
    return
  }
  if (form.newPassword !== form.confirmPassword) {
    errorMessage.value = '两次输入的新密码不一致。'
    return
  }
  if ((form.recoveryQuestion && !form.recoveryAnswer) || (!form.recoveryQuestion && form.recoveryAnswer)) {
    errorMessage.value = '安全问题和答案需同时填写。'
    return
  }
  submitting.value = true
  try {
    if (form.recoveryQuestion && form.recoveryAnswer) {
      await setRecoveryChallenge({ question: form.recoveryQuestion, answer: form.recoveryAnswer })
    }
    await account.changePassword({
      currentPassword: form.currentPassword,
      newPassword: form.newPassword
    })
  } catch (error) {
    errorMessage.value = error?.message || '密码修改失败。'
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.password-page { min-height: 100vh; display: grid; place-items: center; padding: 24px; color: var(--s4j-text-primary); background: var(--s4j-bg); }
.password-card { width: min(520px, 100%); padding: 32px; border: 1px solid var(--s4j-border-hover); border-radius: var(--s4j-radius-panel); background: var(--s4j-surface); box-shadow: var(--s4j-shadow-panel), inset 0 1px 0 var(--s4j-highlight-line); }
.password-kicker { color: var(--s4j-accent); font-family: var(--s4j-font-mono); font-size:var(--s4j-text-sm); letter-spacing: .08em; }.password-card h1 { margin: 6px 0 10px; font-size:var(--s4j-text-3xl); font-weight: var(--s4j-font-weight-heavy); }.password-card > p { color: var(--s4j-text-soft); line-height: var(--s4j-leading-relaxed); }
form { display: grid; gap: 9px; margin-top: 22px; } label { margin-top: 8px; color: var(--s4j-text-primary); font-weight: var(--s4j-font-weight-bold); }
input { min-height: 46px; box-sizing: border-box; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); padding: 0 13px; background: var(--s4j-surface-overlay-strong); color: var(--s4j-text-primary); font-size:var(--s4j-text-lg); }
input:focus { border-color: var(--s4j-accent); outline: none; box-shadow: var(--s4j-focus-ring); }
.password-rule,.password-error { margin: 8px 0 0; padding: 10px 12px; border-radius: var(--s4j-radius-card); font-size:var(--s4j-text-base); line-height: 1.55; }.password-rule { border: 1px solid var(--s4j-border); color: var(--s4j-text-secondary); background: var(--s4j-surface-overlay); }.password-error { border: 1px solid color-mix(in srgb, var(--s4j-danger) 50%, transparent); color: var(--risk-high); background: color-mix(in srgb, var(--s4j-danger) 10%, transparent); }
.recovery-setup { margin: 14px 0 4px; padding: 12px 14px; border: 1px solid var(--s4j-border-hover); border-radius: var(--s4j-radius-panel); color: var(--s4j-text-secondary); font-size:var(--s4j-text-md); }
.recovery-setup summary { cursor: pointer; color: var(--s4j-text-primary); font-weight: var(--s4j-font-weight-bold); }
.recovery-setup label { margin-top: 10px; }
.recovery-setup input { min-height: 44px; }
.password-actions { display: grid; grid-template-columns: 1.4fr 1fr; gap: 10px; margin-top: 12px; }.password-actions button { min-height: 44px; border: 1px solid transparent; border-radius: var(--s4j-radius-control); color: var(--s4j-accent-contrast); background: var(--s4j-accent); font-weight: var(--s4j-font-weight-bold); cursor: pointer; transition: background var(--s4j-duration-fast) var(--s4j-ease-expo); }.password-actions button:hover { background: var(--s4j-accent-hover); }.password-actions .secondary { border-color: var(--s4j-border); color: var(--s4j-text-primary); background: var(--s4j-surface-overlay-strong); }.password-actions .secondary:hover { border-color: var(--s4j-border-hover); background: var(--s4j-surface-overlay-strong); }
@media (max-width:720px) { .password-card { padding: 24px 20px; }.password-actions { grid-template-columns: 1fr; } }
</style>
