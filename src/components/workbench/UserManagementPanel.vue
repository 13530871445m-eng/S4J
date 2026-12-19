<template>
  <section class="user-panel" aria-labelledby="user-management-title">
    <header class="user-panel__header">
      <div>
        <span>本机账号与服务端权限</span>
        <h2 id="user-management-title">用户管理</h2>
        <p>角色和账号状态在服务端生效；禁用、改角色或重置密码会撤销旧会话。</p>
      </div>
      <button type="button" :disabled="loading" @click="loadUsers">刷新列表</button>
    </header>

    <form class="create-user" @submit.prevent="create">
      <h3>创建本机账号</h3>
      <label>用户名<input v-model="draft.username" autocomplete="off" required /></label>
      <label>显示名称<input v-model="draft.displayName" required /></label>
      <label>角色
        <select v-model="draft.roleId">
          <option v-for="role in roles" :key="role.id" :value="role.id">{{ role.label }}</option>
        </select>
      </label>
      <label>初始密码<input v-model="draft.password" type="password" autocomplete="new-password" required /></label>
      <button type="submit" :disabled="saving">{{ saving ? '正在创建…' : '创建账号' }}</button>
    </form>

    <p v-if="errorMessage" class="panel-error" role="alert">{{ errorMessage }}</p>
    <p v-if="loading" class="panel-state" role="status">正在读取本机账号…</p>

    <div v-else class="user-table-wrap">
      <table>
        <thead><tr><th>账号</th><th>显示名称</th><th>角色</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>
          <tr v-for="user in users" :key="user.id">
            <td><strong>{{ user.username }}</strong><small>{{ user.mustChangePassword ? '登录后需改密' : '密码已更新' }}</small></td>
            <td>{{ user.displayName }}</td>
            <td>
              <select
                :value="user.roleId"
                :data-testid="`role-${user.id}`"
                :aria-label="`${user.username}角色`"
                @change="updateRole(user, $event.target.value)"
              >
                <option v-for="role in roles" :key="role.id" :value="role.id">{{ role.label }}</option>
              </select>
            </td>
            <td><span :class="['status-chip', { disabled: !user.isActive }]">{{ user.isActive ? '启用' : '已禁用' }}</span></td>
            <td class="row-actions">
              <button type="button" :data-testid="`status-${user.id}`" @click="toggleStatus(user)">{{ user.isActive ? '禁用' : '启用' }}</button>
              <button type="button" :data-testid="`reset-${user.id}`" @click="askResetPassword(user)">重置密码</button>
              <button type="button" @click="askRevokeSessions(user)">撤销会话</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <aside v-if="oneTimePassword" class="one-time-password" role="status" aria-live="polite">
      <div><strong>临时密码仅本次显示</strong><span>请立即复制并通过安全方式交给账号使用者。</span></div>
      <code>{{ oneTimePassword }}</code>
      <button type="button" @click="oneTimePassword = ''">我已复制，关闭</button>
    </aside>
    <S4jConfirmDialog
      :open="Boolean(pendingAction)"
      :title="pendingAction?.title || '请确认'"
      :message="pendingAction?.message || ''"
      confirm-text="确认"
      cancel-text="取消"
      danger
      @confirm="runPendingAction"
      @cancel="pendingAction = null"
    />
  </section>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'

import * as authApi from '@/services/authApi.js'
import S4jConfirmDialog from '@/components/ui/S4jConfirmDialog.vue'

const roles = [
  { id: 'admin', label: '管理员' },
  { id: 'analyst', label: '分析员' },
  { id: 'reviewer', label: '复核人员' },
  { id: 'viewer', label: '访客' }
]
const users = ref([])
const loading = ref(false)
const saving = ref(false)
const errorMessage = ref('')
const oneTimePassword = ref('')
const pendingAction = ref(null)
const draft = reactive({ username: '', displayName: '', roleId: 'viewer', password: '' })

function accountLabel(user) {
  return user.displayName || user.username
}

function askConfirm(action) {
  pendingAction.value = action
}

async function runPendingAction() {
  const action = pendingAction.value
  pendingAction.value = null
  if (action?.run) await action.run()
}

function replaceUser(nextUser) {
  const index = users.value.findIndex((user) => user.id === nextUser.id)
  if (index >= 0) users.value.splice(index, 1, nextUser)
}

async function loadUsers() {
  loading.value = true
  errorMessage.value = ''
  try {
    const result = await authApi.listUsers()
    users.value = Array.isArray(result.items) ? result.items : []
  } catch (error) {
    errorMessage.value = error?.message || '用户列表读取失败。'
  } finally {
    loading.value = false
  }
}

async function create() {
  saving.value = true
  errorMessage.value = ''
  try {
    const result = await authApi.createUser({ ...draft })
    users.value.push(result.user)
    Object.assign(draft, { username: '', displayName: '', roleId: 'viewer', password: '' })
  } catch (error) {
    errorMessage.value = error?.message || '账号创建失败。'
  } finally {
    saving.value = false
  }
}

async function updateRole(user, roleId) {
  try {
    const result = await authApi.updateUser(user.id, { roleId })
    replaceUser(result.user)
  } catch (error) {
    errorMessage.value = error?.message || '角色修改失败。'
  }
}

async function applyStatus(user) {
  try {
    const result = await authApi.updateUser(user.id, { isActive: !user.isActive })
    replaceUser(result.user)
  } catch (error) {
    errorMessage.value = error?.message || '账号状态修改失败。'
  }
}

function toggleStatus(user) {
  if (!user.isActive) {
    applyStatus(user)
    return
  }
  askConfirm({
    title: '禁用账号',
    message: `将禁用账号「${accountLabel(user)}」，并撤销该账号的现有会话。`,
    run: () => applyStatus(user)
  })
}

async function resetUserPassword(user) {
  oneTimePassword.value = ''
  try {
    const result = await authApi.resetPassword(user.id)
    replaceUser(result.user)
    oneTimePassword.value = result.temporaryPassword
  } catch (error) {
    errorMessage.value = error?.message || '密码重置失败。'
  }
}

function askResetPassword(user) {
  askConfirm({
    title: '重置密码',
    message: `将为「${accountLabel(user)}」生成新的临时密码，并撤销该账号的现有会话。`,
    run: () => resetUserPassword(user)
  })
}

async function revokeUserSessions(user) {
  try {
    await authApi.revokeSessions(user.id)
  } catch (error) {
    errorMessage.value = error?.message || '会话撤销失败。'
  }
}

function askRevokeSessions(user) {
  askConfirm({
    title: '撤销会话',
    message: `将撤销「${accountLabel(user)}」的全部登录会话。对方需要重新登录。`,
    run: () => revokeUserSessions(user)
  })
}

onMounted(loadUsers)
</script>

<style scoped>
.user-panel { min-height: 100%; padding: 24px; color: var(--s4j-text-primary); background: var(--s4j-bg); }
.user-panel__header { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; }.user-panel__header span { color: var(--s4j-accent-soft); font-size:var(--s4j-text-base); }.user-panel__header h2 { margin: 5px 0 7px; font-size: var(--s4j-text-3xl); }.user-panel__header p { max-width: 720px; margin: 0; color: var(--s4j-text-secondary); font-size:var(--s4j-text-md); line-height: 1.65; }
button,select,input { min-height: 40px; box-sizing: border-box; border: 1px solid var(--s4j-text-muted); border-radius: var(--s4j-radius-control); font: inherit; }.user-panel button { padding: 0 12px; color: var(--s4j-text-primary); background: var(--s4j-surface-overlay-strong); cursor: pointer; }.user-panel button:hover,.user-panel button:focus-visible { border-color: var(--s4j-accent-hover); outline: 2px solid color-mix(in srgb, var(--s4j-accent) 24%, transparent); outline-offset: 1px; }
.create-user { display: grid; grid-template-columns: 1fr 1.2fr 160px 1.3fr auto; align-items: end; gap: 12px; margin: 22px 0; padding: 18px; border: 1px solid var(--s4j-border-strong); border-radius: var(--s4j-radius-panel); background: var(--s4j-surface-muted); }.create-user h3 { grid-column: 1 / -1; margin: 0 0 2px; font-size:var(--s4j-text-lg); }.create-user label { display: grid; gap: 6px; color: var(--s4j-text-soft); font-size:var(--s4j-text-base); font-weight: 700; }.create-user input,.create-user select,td select { padding: 0 10px; color: var(--s4j-surface); -webkit-text-fill-color: var(--s4j-surface); background: var(--s4j-white); }.create-user button { border-color: var(--s4j-accent-hover); color: var(--s4j-accent-contrast); background: var(--s4j-accent-soft); font-weight: 750; }
.panel-error,.panel-state { padding: 11px 13px; border-radius: var(--s4j-radius-control); }.panel-error { color: var(--risk-high); background: var(--s4j-danger); }.panel-state { color: var(--s4j-text-soft); background: var(--s4j-bg); }
.user-table-wrap { overflow: auto; border: 1px solid var(--s4j-border-strong); border-radius: var(--s4j-radius-panel); } table { width: 100%; min-width: 820px; border-collapse: collapse; background: var(--s4j-surface); } th,td { padding: 13px 14px; border-bottom: 1px solid var(--s4j-surface-elevated); text-align: left; vertical-align: middle; } th { color: var(--s4j-text-soft); background: var(--s4j-surface-muted); font-size:var(--s4j-text-base); } td { color: var(--s4j-text-primary); font-size:var(--s4j-text-md); } td strong,td small { display: block; } td small { margin-top: 3px; color: var(--s4j-text-secondary); }.status-chip { display: inline-flex; padding: 5px 9px; border-radius: 999px; color: var(--risk-low); background: color-mix(in srgb, var(--risk-low) 20%, transparent); }.status-chip.disabled { color: var(--risk-high); background: color-mix(in srgb, var(--risk-extreme) 20%, transparent); }.row-actions { display: flex; flex-wrap: wrap; gap: 7px; }.row-actions button { min-height: 40px; font-size: var(--s4j-text-sm); }
.one-time-password { position: sticky; bottom: 18px; display: grid; grid-template-columns: minmax(220px,1fr) minmax(220px,auto) auto; align-items: center; gap: 14px; margin-top: 18px; padding: 15px; border: 2px solid var(--risk-medium); border-radius: var(--s4j-radius-panel); color: var(--risk-medium); background: var(--risk-medium); box-shadow: var(--s4j-shadow-panel); }.one-time-password div { display: grid; gap: 4px; }.one-time-password span { color: var(--risk-medium); font-size:var(--s4j-text-base); }.one-time-password code { overflow-wrap: anywhere; padding: 9px 11px; border-radius: var(--s4j-radius-control); color: var(--s4j-bg); background: var(--risk-medium); font-size:var(--s4j-text-md); }
@media (max-width: 1080px) { .create-user { grid-template-columns: 1fr 1fr; }.create-user button { min-height: 44px; }.one-time-password { grid-template-columns: 1fr; } }
@media (max-width: 720px) { .user-panel { padding: 18px 12px; }.user-panel__header { display: grid; }.create-user { grid-template-columns: 1fr; } .user-table-wrap th:nth-child(2), .user-table-wrap td:nth-child(2) { display: none; } .row-actions { flex-direction: column; align-items: stretch; } }
</style>
