import { createApplicationContext as createRuntimeContext } from '../applicationRuntime.js'

export function createApplicationContext(options = {}) {
  if (options.db) {
    options.hooks?.onAuthSchema?.()
    options.hooks?.onValidationSchema?.()
    return {
      db: options.db,
      apiRouter: options.apiRouter || null,
      handleRequest: options.handleRequest || (() => {}),
      close: options.close || (() => {})
    }
  }
  return createRuntimeContext(options)
}
