<template>
  <main class="recovery-page">
    <section class="recovery-card" aria-labelledby="recovery-title">
      <span class="recovery-kicker">找回密码</span>
      <h1 id="recovery-title">通过安全问题重置密码</h1>
      <p>输入本机账号，回答预设的安全问题即可重置密码。重置后需使用新密码登录并再次修改。</p>

      <form v-if="step === 'request'" @submit.prevent="fetchQuestion">
        <label for="recovery-username">用户名</label>
        <input
          id="recovery-username"
          v-model="form.userName"
          type="text"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          placeholder="请输入本机账号"
          :disabled="submitting"
        />
        <p v-if="errorMessage" class="recovery-error" role="alert">{{ errorMessage }}</p>
        <div class="recovery-actions">
          <button type="submit" :disabled="submitting">{{ submitting ? '正在查询…' : '下一步' }}</button>
          <button type="button" class="secondary" :disabled="submitting" @click="$emit('cancel')">返回登录</button>
        </div>
      </form>

      <form v-else-if="step === 'answer'" @submit.prevent="submit">
        <p class="recovery-question">安全问题：<strong>{{ question }}</strong></p>

        <label for="recovery-answer">你的答案</label>
        <input
          id="recovery-answer"
          v-model="form.answer"
          type="text"
          autocomplete="off"
          placeholder="请输入安全问题的答案"
          :disabled="submitting"
        />

        <label for="recovery-new-password">新密码</label>
        <input
          id="recovery-new-password"
          v-model="form.newPassword"
          type="password"
          autocomplete="new-password"
          placeholder="至少 10 位，含字母与非字母字符"
          :disabled="submitting"
        />

        <label for="recovery-confirm-password">确认新密码</label>
        <input
          id="recovery-confirm-password"
          v-model="form.confirmPassword"
          type="password"
          autocomplete="new-password"
          placeholder="再次输入新密码"
          :disabled="submitting"
        />

        <p class="recovery-rule">新密码至少 10 个字符，不能包含用户名，且需同时包含字母和非字母字符。</p>
        <p v-if="errorMessage" class="recovery-error" role="alert">{{ errorMessage }}</p>

        <div class="recovery-actions">
          <button type="submit" :disabled="submitting">{{ submitting ? '正在重置…' : '重置密码' }}</button>
          <button type="button" class="secondary" :disabled="submitting" @click="resetToStart">重新输入账号</button>
        </div>
      </form>

      <div v-else class="recovery-done">
        <p class="recovery-success">密码已重置成功。</p>
        <p>请使用新密码重新登录，并在登录后再次修改密码。</p>
        <div class="recovery-actions">
          <button type="button" @click="$emit('cancel')">返回登录</button>
        </div>
      </div>
    </section>
  </main>
</template>

<script setup>
import { reactive, ref } from 'vue'

import { getRecoveryQuestion, resetPasswordWithAnswer } from '@/services/authApi'

defineEmits(['cancel'])

const step = ref('request')
const question = ref('')
const submitting = ref(false)
const errorMessage = ref('')
const form = reactive({ userName: '', answer: '', newPassword: '', confirmPassword: '' })

function resetToStart() {
  step.value = 'request'
  question.value = ''
  form.answer = ''
  form.newPassword = ''
  form.confirmPassword = ''
  errorMessage.value = ''
}

async function fetchQuestion() {
  errorMessage.value = ''
  if (!form.userName.trim()) {
    errorMessage.value = '请输入用户名。'
    return
  }
  submitting.value = true
  try {
    const result = await getRecoveryQuestion(form.userName.trim())
    question.value = result.question
    step.value = 'answer'
  } catch (error) {
    errorMessage.value = error?.message || '查询安全问题失败。'
  } finally {
    submitting.value = false
  }
}

async function submit() {
  errorMessage.value = ''
  if (!form.answer || !form.newPassword) {
    errorMessage.value = '请完整填写答案和新密码。'
    return
  }
  if (form.newPassword !== form.confirmPassword) {
    errorMessage.value = '两次输入的新密码不一致。'
    return
  }
  submitting.value = true
  try {
    await resetPasswordWithAnswer({
      username: form.userName.trim(),
      answer: form.answer,
      newPassword: form.newPassword,
      confirmPassword: form.confirmPassword
    })
    step.value = 'done'
  } catch (error) {
    errorMessage.value = error?.message || '密码重置失败。'
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.recovery-page { min-height: 100vh; display: grid; place-items: center; padding: 24px; color: var(--s4j-text-primary); background: var(--s4j-bg); }
.recovery-card { width: min(520px, 100%); padding: 32px; border: 1px solid var(--s4j-border-hover); border-radius: var(--s4j-radius-panel); background: var(--s4j-surface); box-shadow: var(--s4j-shadow-panel), inset 0 1px 0 var(--s4j-highlight-line); }
.recovery-kicker { color: var(--s4j-accent); font-family: var(--s4j-font-mono); font-size:var(--s4j-text-sm); letter-spacing: .08em; }
.recovery-card h1 { margin: 6px 0 10px; font-size:var(--s4j-text-3xl); font-weight: var(--s4j-font-weight-heavy); }
.recovery-card > p { color: var(--s4j-text-soft); line-height: var(--s4j-leading-relaxed); }
form { display: grid; gap: 9px; margin-top: 22px; }
label { margin-top: 8px; color: var(--s4j-text-primary); font-weight: var(--s4j-font-weight-bold); }
input { min-height: 46px; box-sizing: border-box; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); padding: 0 13px; background: var(--s4j-surface-overlay-strong); color: var(--s4j-text-primary); font-size:var(--s4j-text-lg); }
input:focus { border-color: var(--s4j-accent); outline: none; box-shadow: var(--s4j-focus-ring); }
.recovery-question { margin: 4px 0 0; color: var(--s4j-text-primary); }
.recovery-rule,.recovery-error { margin: 8px 0 0; padding: 10px 12px; border-radius: var(--s4j-radius-card); font-size:var(--s4j-text-base); line-height: 1.55; }
.recovery-rule { border: 1px solid var(--s4j-border); color: var(--s4j-text-secondary); background: var(--s4j-surface-overlay); }
.recovery-error { border: 1px solid color-mix(in srgb, var(--s4j-danger) 50%, transparent); color: var(--risk-high); background: color-mix(in srgb, var(--s4j-danger) 10%, transparent); }
.recovery-success { color: var(--s4j-accent); font-weight: var(--s4j-font-weight-bold); }
.recovery-done { margin-top: 22px; color: var(--s4j-text-soft); line-height: var(--s4j-leading-relaxed); }
.recovery-actions { display: grid; grid-template-columns: 1.4fr 1fr; gap: 10px; margin-top: 12px; }
.recovery-actions button { min-height: 44px; border: 1px solid transparent; border-radius: var(--s4j-radius-control); color: var(--s4j-accent-contrast); background: var(--s4j-accent); font-weight: var(--s4j-font-weight-bold); cursor: pointer; transition: background var(--s4j-duration-fast) var(--s4j-ease-expo); }
.recovery-actions button:hover { background: var(--s4j-accent-hover); }
.recovery-actions .secondary { border-color: var(--s4j-border); color: var(--s4j-text-primary); background: var(--s4j-surface-overlay-strong); }
.recovery-actions .secondary:hover { border-color: var(--s4j-border-hover); }
.recovery-actions button:disabled { opacity: .7; cursor: wait; }
@media (max-width:720px) { .recovery-card { padding: 24px 20px; } .recovery-actions { grid-template-columns: 1fr; } }
</style>
