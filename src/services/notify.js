import { toastStore } from './toastStore.js'

const recent = new Map()

function show(level, message) {
  return toastStore.push({ level, message: String(message ?? '') })
}

export const notifyInfo = (message) => show('info', message)
export const notifySuccess = (message) => show('success', message)
export const notifyWarning = (message) => show('warning', message)
export const notifyError = (message) => show('error', message)

export function notifyCaught(error, fallback, { dedupeMs = 0, key } = {}) {
  if (!error || error.name === 'AbortError' || error.code === 'ABORT_ERR') return null
  const message = error.message || fallback || '操作失败'
  if (dedupeMs > 0) {
    const stampKey = key || message
    const now = Date.now()
    if (now - (recent.get(stampKey) || 0) < dedupeMs) return null
    recent.set(stampKey, now)
  }
  return notifyError(message)
}

export function resetNotifyDedupe() {
  recent.clear()
}
