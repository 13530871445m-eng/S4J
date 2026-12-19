import { nextTick, onBeforeUnmount, onMounted, unref, watch } from 'vue'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(',')

const dialogStack = []
let listening = false

function listFocusable(root) {
  if (!root?.querySelectorAll) return []
  return Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)).filter((element) => {
    if (element.getAttribute('aria-hidden') === 'true') return false
    return !element.closest('[aria-hidden="true"]')
  })
}

function onDocumentKeydown(event) {
  const entry = dialogStack[dialogStack.length - 1]
  entry?.handleKeydown(event)
}

function ensureListening() {
  if (listening || typeof document === 'undefined') return
  document.addEventListener('keydown', onDocumentKeydown)
  listening = true
}

function releaseListening() {
  if (dialogStack.length || !listening || typeof document === 'undefined') return
  document.removeEventListener('keydown', onDocumentKeydown)
  listening = false
}

export function useDialogA11y({
  openRef,
  containerRef,
  onClose,
  initialFocusSelector = '',
  closeOnEscape = true
} = {}) {
  let previous = null
  const entry = {
    handleKeydown(event) {
      if (!unref(openRef)) return
      const root = containerRef?.value
      if (!root) return
      if (event.key === 'Escape' && closeOnEscape) {
        event.preventDefault()
        event.stopPropagation()
        onClose?.()
        return
      }
      if (event.key !== 'Tab') return
      const nodes = listFocusable(root)
      if (!nodes.length) {
        event.preventDefault()
        root.focus?.()
        return
      }
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      const active = document.activeElement
      const inside = root.contains(active)
      if (event.shiftKey) {
        if (!inside || active === first) {
          event.preventDefault()
          last.focus()
        }
        return
      }
      if (!inside || active === last) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  function activate() {
    const root = containerRef?.value
    if (!root || !unref(openRef)) return
    if (!previous && typeof document !== 'undefined') previous = document.activeElement
    if (root.setAttribute && !root.hasAttribute('tabindex')) root.setAttribute('tabindex', '-1')
    const preferred = initialFocusSelector ? root.querySelector?.(initialFocusSelector) : null
    ;(preferred || root).focus?.()
    const index = dialogStack.lastIndexOf(entry)
    if (index >= 0) dialogStack.splice(index, 1)
    dialogStack.push(entry)
    ensureListening()
  }

  function deactivate() {
    const index = dialogStack.lastIndexOf(entry)
    if (index >= 0) dialogStack.splice(index, 1)
    releaseListening()
    const target = previous
    previous = null
    if (target && typeof target.focus === 'function' && typeof document !== 'undefined' && document.contains(target)) {
      target.focus()
    }
  }

  onMounted(() => {
    if (unref(openRef)) nextTick(activate)
  })

  if (openRef) {
    watch(openRef, (open) => {
      if (open) nextTick(activate)
      else deactivate()
    }, { flush: 'post' })
  }

  onBeforeUnmount(() => {
    deactivate()
  })

  return { activate, deactivate }
}
