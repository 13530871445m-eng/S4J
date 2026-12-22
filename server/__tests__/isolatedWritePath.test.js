import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { initializeAuthSchema } from '../auth/schema.js'
import { createUserRepository } from '../auth/userRepository.js'

const TEST_PORT = 35100 + Math.floor(Math.random() * 700)
const SERVER_START_TIMEOUT_MS = 30000
const officialDb = path.join(process.cwd(), 'server', 'data', 's4j.sqlite')
const officialSnapshot = path.join(process.cwd(), 'server', 'workspace', 'accidents.json')

let serverProcess = null
let sessionCookie = ''
let csrfToken = ''
const testDirectory = mkdtempSync(path.join(tmpdir(), 's4j-isolated-write-'))
const testDatabasePath = path.join(testDirectory, 'isolated.sqlite')
const testSnapshotPath = path.join(testDirectory, 'accidents.json')

function fileStamp(filePath) {
  if (!existsSync(filePath)) return null
  const stat = statSync(filePath)
  return { size: stat.size, mtimeMs: stat.mtimeMs }
}

const officialBefore = {
  db: fileStamp(officialDb),
  snapshot: fileStamp(officialSnapshot)
}

async function waitForServer() {
  const deadline = Date.now() + SERVER_START_TIMEOUT_MS
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${TEST_PORT}/api/health`)
      if (response.ok) return
    } catch {
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  throw new Error('Timed out waiting for isolated backend to start')
}

function authHeaders(extra = {}) {
  return {
    Cookie: sessionCookie,
    'X-CSRF-Token': csrfToken,
    ...extra
  }
}

beforeAll(async () => {
  const db = new DatabaseSync(testDatabasePath)
  initializeAuthSchema(db)
  const users = createUserRepository(db)
  await users.createUser({
    username: 'isolated-admin',
    displayName: '隔离库管理员',
    password: 'Safe-Isolated-2026!',
    roleId: 'admin',
    mustChangePassword: false
  })
  db.close()

  serverProcess = spawn(process.execPath, [path.join(process.cwd(), 'server', 'index.js')], {
    cwd: process.cwd(),
    windowsHide: true,
    env: {
      ...process.env,
      S4J_LOCAL_MODE: 'false',
      S4J_BACKEND_PORT: String(TEST_PORT),
      S4J_ANALYSIS_PREWARM_LIMIT: '0',
      S4J_DB_PATH: testDatabasePath,
      S4J_WORKSPACE_SNAPSHOT_PATH: testSnapshotPath
    },
    stdio: 'ignore'
  })

  await waitForServer()
  const login = await fetch(`http://127.0.0.1:${TEST_PORT}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'isolated-admin', password: 'Safe-Isolated-2026!' })
  })
  const payload = await login.json()
  if (!login.ok) throw new Error(`Isolated login failed: ${JSON.stringify(payload)}`)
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

describe('isolated write-path verification', () => {
  it('saves curation data, exports reports and edits risk points without touching official files', async () => {
    const imported = await fetch(`http://127.0.0.1:${TEST_PORT}/api/accidents/import`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        sourceName: 'isolated-write-path-fixture',
        items: [{
          id: 'iso-1',
          事故名称: '隔离库验证用虚构记录',
          事故类型: '泄漏',
          事故等级: '一般事故',
          直接原因: '密封失效',
          间接原因: '',
          工艺设备: '储罐阀门',
          化工工艺: '',
          accimapCauses: []
        }]
      })
    })
    expect(imported.ok).toBe(true)

    const rejectedId = await fetch(`http://127.0.0.1:${TEST_PORT}/api/accidents/..%2Fetc`, {
      headers: authHeaders()
    })
    expect(rejectedId.status).toBe(400)

    const updated = await fetch(`http://127.0.0.1:${TEST_PORT}/api/accidents/iso-1`, {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ 间接原因: '检维修不到位', accimapCauses: [21] })
    })
    expect(updated.ok).toBe(true)
    expect((await updated.json()).item['间接原因']).toBe('检维修不到位')

    const fiveWhy = await fetch(`http://127.0.0.1:${TEST_PORT}/api/accidents/iso-1/five-why`, {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ steps: [{ question: '为什么泄漏？', answer: '密封失效' }] })
    })
    expect(fiveWhy.ok).toBe(true)

    const measure = await fetch(`http://127.0.0.1:${TEST_PORT}/api/accidents/iso-1/measures`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        measureType: '工程技术',
        content: '更换密封件',
        responsible: '设备员',
        verifyMethod: '复查',
        status: '待办'
      })
    })
    expect(measure.ok).toBe(true)
    const measurePayload = await measure.json()
    const closedWithoutVerify = await fetch(`http://127.0.0.1:${TEST_PORT}/api/accidents/iso-1/measures/${measurePayload.item.id}`, {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        measureType: '工程技术',
        content: '更换密封件',
        responsible: '设备员',
        status: '已闭环'
      })
    })
    expect(closedWithoutVerify.status).toBe(400)
    const closed = await fetch(`http://127.0.0.1:${TEST_PORT}/api/accidents/iso-1/measures/${measurePayload.item.id}`, {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        measureType: '工程技术',
        content: '更换密封件',
        responsible: '设备员',
        verifyMethod: '复查',
        status: '已闭环'
      })
    })
    expect(closed.ok).toBe(true)

    const session = await fetch(`http://127.0.0.1:${TEST_PORT}/api/accidents/iso-1/sessions`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ method: 'AcciMap', hypothesis: '密封失效', conclusion: '先更换密封' })
    })
    expect(session.ok).toBe(true)

    const detail = await fetch(`http://127.0.0.1:${TEST_PORT}/api/accidents/iso-1`, {
      headers: authHeaders()
    })
    const detailPayload = await detail.json()
    expect(detail.ok).toBe(true)
    expect(detailPayload.item['间接原因']).toBe('检维修不到位')
    expect(detailPayload.measures?.some((item) => item.content === '更换密封件')).toBe(true)
    expect(detailPayload.sessions?.some((item) => item.conclusion === '先更换密封')).toBe(true)
    expect(detailPayload.fiveWhy?.steps?.[0]?.answer).toBe('密封失效')

    const docx = await fetch(`http://127.0.0.1:${TEST_PORT}/api/accidents/iso-1/investigation-report`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ format: 'docx' })
    })
    expect(docx.ok).toBe(true)
    expect(docx.headers.get('content-type')).toContain('wordprocessingml')
    expect((await docx.arrayBuffer()).byteLength).toBeGreaterThan(1000)

    const pdf = await fetch(`http://127.0.0.1:${TEST_PORT}/api/accidents/iso-1/investigation-report`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ format: 'pdf' })
    })
    expect(pdf.ok).toBe(true)
    expect(pdf.headers.get('content-type')).toContain('application/pdf')
    const pdfBytes = Buffer.from(await pdf.arrayBuffer())
    expect(pdfBytes.subarray(0, 4).toString()).toBe('%PDF')

    const created = await fetch(`http://127.0.0.1:${TEST_PORT}/api/risk-points`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id: 'ISO-RP-1', name: '隔离库风险点' })
    })
    expect(created.status).toBe(201)

    const riskUpdated = await fetch(`http://127.0.0.1:${TEST_PORT}/api/risk-points/ISO-RP-1`, {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name: '隔离库风险点-已修订' })
    })
    expect(riskUpdated.ok).toBe(true)

    const listed = await fetch(`http://127.0.0.1:${TEST_PORT}/api/risk-points`, {
      headers: authHeaders()
    })
    expect((await listed.json()).items.some((item) => item.id === 'ISO-RP-1' && item.name === '隔离库风险点-已修订')).toBe(true)

    const removed = await fetch(`http://127.0.0.1:${TEST_PORT}/api/risk-points/ISO-RP-1`, {
      method: 'DELETE',
      headers: authHeaders()
    })
    expect(removed.ok).toBe(true)

    const refusedExport = await fetch(`http://127.0.0.1:${TEST_PORT}/api/accidents/export-snapshot`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ confirm: 'nope' })
    })
    expect(refusedExport.status).toBe(400)
    expect(existsSync(testSnapshotPath)).toBe(false)

    const exported = await fetch(`http://127.0.0.1:${TEST_PORT}/api/accidents/export-snapshot`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ confirm: 'EXPORT_RUNTIME_SNAPSHOT' })
    })
    expect(exported.ok).toBe(true)
    expect(existsSync(testSnapshotPath)).toBe(true)

    expect(fileStamp(officialSnapshot)).toEqual(officialBefore.snapshot)
    expect(testDatabasePath).not.toBe(officialDb)
    if (existsSync(officialDb)) {
      const official = new DatabaseSync(officialDb, { readOnly: true })
      const leaked = official.prepare('SELECT external_id FROM accidents WHERE external_id = ?').get('iso-1')
      official.close()
      expect(leaked).toBeUndefined()
    }
  }, 60000)
})
