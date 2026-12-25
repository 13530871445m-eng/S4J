import { loadServerConfig } from './config.js'
import { createApplicationContext } from './createContext.js'
import { createHttpServer } from './createServer.js'

export function createApplication(options = {}) {
  const config = options.config || loadServerConfig(options.env)
  const context = createApplicationContext({ ...options, config })
  const server = createHttpServer(context)
  let closed = false

  async function close() {
    if (closed) return
    closed = true
    if (server.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve())
      })
    }
    await context.close?.()
  }

  return { ...context, config, server, close }
}

export async function startApplication(options = {}) {
  const application = createApplication(options)
  if (application.ready) {
    await application.ready
  }
  await new Promise((resolve, reject) => {
    application.server.once('error', reject)
    const onListening = () => {
      application.server.removeListener('error', reject)
      resolve()
    }
    if (application.config.host) application.server.listen(application.config.port, application.config.host, onListening)
    else application.server.listen(application.config.port, onListening)
  })
  application.scheduleAnalysisWarmup?.('startup')
  return application
}

export async function shutdownApplication(application) {
  await application?.close?.()
}
