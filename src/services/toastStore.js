import { reactive } from 'vue'

export const TOAST_LIMIT = 4
export const TOAST_TIMEOUT_MS = 2600

const LEVELS = new Set(['info', 'success', 'warning', 'error'])
const state = reactive({ items: [] })
const timers = new Map()
let sequence = 0

function clearTimer(id) {
  const timer = timers.get(id)
  if (timer == null) return
  clearTimeout(timer)
  timers.delete(id)
}

export function dismissToast(id) {
  clearTimer(id)
  const index = state.items.findIndex((item) => item.id === id)
  if (index >= 0) state.items.splice(index, 1)
}

export function pushToast({ level = 'info', message, timeout = TOAST_TIMEOUT_MS } = {}) {
  const text = String(message ?? '').trim()
  if (!text) return null
  const normalized = LEVELS.has(level) ? level : 'info'
  const id = ++sequence
  state.items.push({
    id,
    level: normalized,
    message: text,
    role: normalized === 'error' || normalized === 'warning' ? 'alert' : 'status'
  })
  while (state.items.length > TOAST_LIMIT) dismissToast(state.items[0].id)
  if (timeout > 0) timers.set(id, setTimeout(() => dismissToast(id), timeout))
  return id
}

export function resetToastStore() {
  for (const id of [...timers.keys()]) clearTimer(id)
  state.items.splice(0, state.items.length)
}

export const toastStore = Object.freeze({
  state,
  push: pushToast,
  dismiss: dismissToast,
  reset: resetToastStore
})
