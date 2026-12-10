import { EventEmitter } from 'node:events'

const TERMINAL_EVENT_TYPES = new Set([
  'run_completed',
  'run_failed',
  'run_cancelled'
])

const TERMINAL_STATUSES = new Set([
  'completed',
  'partial',
  'failed',
  'cancelled'
])

export function isTerminalEventType(eventType) {
  return TERMINAL_EVENT_TYPES.has(eventType)
}

export function isTerminalRunStatus(status) {
  return TERMINAL_STATUSES.has(status)
}

export function createRunEventBus({ repository } = {}) {
  if (!repository || typeof repository.appendEvent !== 'function') {
    throw new TypeError('repository.appendEvent is required')
  }
  if (typeof repository.listEventsAfter !== 'function') {
    throw new TypeError('repository.listEventsAfter is required')
  }

  const emitter = new EventEmitter()
  emitter.setMaxListeners(0)

  function getOwnedRun(...args) {
    return repository.getOwnedRun(...args)
  }

  function updateRunStatus(...args) {
    return repository.updateRunStatus(...args)
  }

  function listMessages(...args) {
    return repository.listMessages(...args)
  }

  function appendMessage(...args) {
    return repository.appendMessage(...args)
  }

  function appendEvent(runId, eventType, payload) {
    const event = repository.appendEvent(runId, eventType, payload)
    notify(runId, event)
    return event
  }

  function notify(runId, event) {
    emitter.emit(`event:${runId}`, event)
  }

  function subscribe(runId, listener) {
    if (typeof listener !== 'function') return () => {}
    const handler = (event) => {
      try { listener(event) } catch { /* listener errors are non-fatal */ }
    }
    emitter.on(`event:${runId}`, handler)
    return function unsubscribe() {
      emitter.off(`event:${runId}`, handler)
    }
  }

  function replay(runId, afterSequence = 0) {
    return repository.listEventsAfter(runId, afterSequence)
  }

  return {
    getOwnedRun,
    updateRunStatus,
    appendEvent,
    listMessages,
    appendMessage,
    listEventsAfter: replay,
    subscribe,
    replay,
    isTerminalEventType,
    isTerminalRunStatus
  }
}
