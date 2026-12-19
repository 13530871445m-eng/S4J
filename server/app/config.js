import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertSafeDatabasePath, resolveDatabasePath } from '../security/dataPaths.js'

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function isLocalMode(env = process.env) {
  return String(env.S4J_LOCAL_MODE || '').trim().toLowerCase() === 'true'
}

export function loadServerConfig(env = process.env) {
  const localMode = isLocalMode(env)
  const requestedHost = String(env.S4J_HOST || '').trim()
  return Object.freeze({
    serverDir,
    port: Number(env.S4J_BACKEND_PORT || 3030),
    databasePath: assertSafeDatabasePath(resolveDatabasePath(env.S4J_DB_PATH, path.join(serverDir, 'data', 's4j.sqlite'))),
    localMode,
    host: localMode ? '127.0.0.1' : (requestedHost || '127.0.0.1')
  })
}
