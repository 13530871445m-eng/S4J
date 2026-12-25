import { createRuntime } from '../applicationRuntime.js'

export function createApplicationContext(options = {}) {
  if (options.db && (options.hooks || options.apiRouter || options.handleRequest)) {
    options.hooks?.onAuthSchema?.()
    options.hooks?.onValidationSchema?.()
    return {
      db: options.db,
      apiRouter: options.apiRouter || null,
      handleRequest: options.handleRequest || (() => {}),
      close: options.close || (() => {})
    }
  }
  return createRuntime({ ...(options.config || {}), ...options })
}
