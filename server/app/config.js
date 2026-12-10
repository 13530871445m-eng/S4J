import path from 'node:path'
import { fileURLToPath } from 'node:url'

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function loadServerConfig(env = process.env) {
  return Object.freeze({
    serverDir,
    port: Number(env.S4J_BACKEND_PORT || 3030),
    databasePath: env.S4J_DB_PATH ? path.resolve(env.S4J_DB_PATH) : path.join(serverDir, 'data', 's4j.sqlite')
  })
}
