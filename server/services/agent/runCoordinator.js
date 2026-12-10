import { AgentError, AGENT_ERROR_CODES } from './errors.js'
import { isTerminalEventType } from './runEventBus.js'

export function createRunCoordinator({
  orchestrator,
  repository,
  eventBus,
  now = () => new Date().toISOString()
} = {}) {
  if (!orchestrator || typeof orchestrator.run !== 'function') {
    throw new TypeError('orchestrator.run is required')
  }
  if (!repository || typeof repository.getOwnedRun !== 'function') {
    throw new TypeError('repository.getOwnedRun is required')
  }
  if (!repository || typeof repository.updateRunStatus !== 'function') {
    throw new TypeError('repository.updateRunStatus is required')
  }
  if (!eventBus || typeof eventBus.subscribe !== 'function') {
    throw new TypeError('eventBus.subscribe is required')
  }

  const controllers = new Map()
  const promises = new Map()

  function start({ runId, user, input, evidenceIndex } = {}) {
    if (!runId) {
      throw new AgentError(AGENT_ERROR_CODES.RUN_NOT_FOUND, 'runId 是必需的。', { statusCode: 400 })
    }
    if (controllers.has(runId)) {
      throw new AgentError(
        AGENT_ERROR_CODES.RUN_CONFLICT,
        '该运行已在进行中。',
        { statusCode: 409, details: { runId } }
      )
    }

    const controller = new AbortController()
    controllers.set(runId, controller)

    const promise = (async () => {
      try {
        const result = await orchestrator.run({
          runId,
          user,
          input,
          signal: controller.signal,
          evidenceIndex
        })
        return result
      } catch (error) {
        const isCancelled = error?.code === AGENT_ERROR_CODES.RUN_CANCELLED
        try {
          if (isCancelled) {
            repository.updateRunStatus(runId, 'cancelled', { cancelledAt: now() })
            eventBus.appendEvent(runId, 'run_cancelled', { reason: 'aborted', error: error?.message })
          } else {
            repository.updateRunStatus(runId, 'failed', {
              completedAt: now(),
              errorCode: error?.code || 'COORDINATOR_ERROR'
            })
            eventBus.appendEvent(runId, 'run_failed', { error: error?.message || String(error) })
          }
        } catch { /* persistence failure is non-fatal here */ }
        throw error
      } finally {
        controllers.delete(runId)
      }
    })()

    promises.set(runId, promise)
    promise.finally(() => {
      promises.delete(runId)
    })

    return promise
  }

  function cancel(runId, userId) {
    const run = repository.getOwnedRun(runId, userId)
    if (!run) return false
    const controller = controllers.get(runId)
    if (!controller) return false
    controller.abort()
    return true
  }

  function isRunning(runId) {
    return controllers.has(runId)
  }

  function waitFor(runId) {
    const promise = promises.get(runId)
    if (promise) return promise
    return Promise.resolve(null)
  }

  return { start, cancel, isRunning, waitFor }
}
