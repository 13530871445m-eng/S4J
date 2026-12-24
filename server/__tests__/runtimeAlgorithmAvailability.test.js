import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { initializeAuthSchema } from '../auth/schema.js'
import { createUserRepository } from '../auth/userRepository.js'

const TEST_PORT = 34000 + Math.floor(Math.random() * 1000)
const SERVER_START_TIMEOUT_MS = 30000

let serverProcess = null
let sessionCookie = ''
let csrfToken = ''
const testDirectory = mkdtempSync(path.join(tmpdir(), 's4j-runtime-auth-'))
const testDatabasePath = path.join(testDirectory, 'runtime.sqlite')

async function waitForServer() {
  const deadline = Date.now() + SERVER_START_TIMEOUT_MS
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${TEST_PORT}/api/health`)
      if (response.ok) {
        return
      }
    } catch {
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  throw new Error('Timed out waiting for test backend to start')
}

beforeAll(async () => {
  const projectDir = process.cwd()
  const serverEntry = path.join(projectDir, 'server', 'index.js')
  const db = new DatabaseSync(testDatabasePath)
  initializeAuthSchema(db)
  const users = createUserRepository(db)
  await users.createUser({
    username: 'runtimecheck',
    displayName: '运行时检查',
    password: 'Safe-Runtime-2026!',
    roleId: 'admin',
    mustChangePassword: false
  })
  db.close()
  serverProcess = spawn(process.execPath, [serverEntry], {
    cwd: projectDir,
    windowsHide: true,
    env: {
      ...process.env,
      S4J_BACKEND_PORT: String(TEST_PORT),
      S4J_ANALYSIS_PREWARM_LIMIT: '0',
      S4J_DB_PATH: testDatabasePath
    },
    stdio: 'ignore'
  })

  await waitForServer()
  const login = await fetch(`http://127.0.0.1:${TEST_PORT}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'runtimecheck', password: 'Safe-Runtime-2026!' })
  })
  const payload = await login.json()
  if (!login.ok) throw new Error(`Runtime test login failed: ${JSON.stringify(payload)}`)
  sessionCookie = String(login.headers.get('set-cookie') || '').split(';')[0]
  csrfToken = payload.csrfToken
}, 40000)

afterAll(async () => {
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill('SIGKILL')
    await new Promise((resolve) => serverProcess.once('exit', resolve))
  }
  rmSync(testDirectory, { recursive: true, force: true })
})

const skipOptionalSemanticInCi = process.env.CI === 'true' && process.env.S4J_ENABLE_SEMANTIC_CI !== '1'

describe('runtime algorithm availability', () => {
  it.skipIf(skipOptionalSemanticInCi)('serves semantic similarity from the Python runtime instead of fallback mode', async () => {
    const response = await fetch(`http://127.0.0.1:${TEST_PORT}/api/semantic/similarity`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
        'X-CSRF-Token': csrfToken
      },
      body: JSON.stringify({
        rowsA: ['reactor explosion'],
        rowsB: ['reactor explosion', 'storage tank leak', 'hot work explosion']
      })
    })
    const payload = await response.json()

    expect(payload.status, JSON.stringify(payload)).toBe('ok')
    expect(payload.matrix?.[0]?.[0]).toBeCloseTo(1, 3)
  }, 120000)

  it('keeps the BN build endpoint on the V2 Python path', async () => {
    const response = await fetch(`http://127.0.0.1:${TEST_PORT}/api/bn/inference`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
        'X-CSRF-Token': csrfToken
      },
      body: JSON.stringify({
        cmd: 'build',
        accidents: [
          { accimapCauses: [27, 30] },
          { accimapCauses: [27] },
          { accimapCauses: [30, 28] }
        ],
        cause_map: {
          27: { num: 27, levelId: 1 },
          28: { num: 28, levelId: 1 },
          30: { num: 30, levelId: 1 }
        }
      })
    })
    const payload = await response.json()

    expect(payload.status).toBe('ok')
    expect(Array.isArray(payload.nodes)).toBe(true)
    expect(payload.nodes.length).toBeGreaterThan(0)
  }, 120000)
})
