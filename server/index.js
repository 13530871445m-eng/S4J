import { startApplication } from './app/lifecycle.js'

const application = await startApplication()

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await application.close()
    process.exit(0)
  })
}
