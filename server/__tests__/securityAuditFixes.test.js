import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'

import { readJsonBody } from '../httpUtils.js'
import registerMeta from '../routes/meta.js'
import registerReports from '../routes/reports.js'
import registerSpecialGas from '../routes/specialGas.js'
import { buildBaseBundle, buildDeepVerifiedBundle } from '../services/workbench/analysisBundle.js'

const tempDirs = []
function tempDir(prefix) {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop(), { recursive: true, force: true })
})

function fakeRouter() {
  const routes = new Map()
  return {
    routes,
    get: (pattern, handler) => routes.set(`GET ${pattern}`, handler),
    post: (pattern, handler) => routes.set(`POST ${pattern}`, handler)
  }
}

function readableJson(value) {
  return Readable.from([Buffer.from(JSON.stringify(value), 'utf8')])
}

describe('request body input errors', () => {
  it('marks invalid JSON as a readable 400 error', async () => {
    const req = Readable.from([Buffer.from('{bad', 'utf8')])
    await expect(readJsonBody(req)).rejects.toMatchObject({
      code: 'INVALID_JSON',
      statusCode: 400,
      expose: true
    })
  })

  it('marks oversized bodies as 413 without destroying the request before a response can be sent', async () => {
    const req = new Readable({ read() {}, autoDestroy: false })
    req.push(Buffer.alloc(64, 0x61))
    req.push(Buffer.alloc(64, 0x62))
    await expect(readJsonBody(req, 100)).rejects.toMatchObject({
      code: 'BODY_TOO_LARGE',
      statusCode: 413,
      expose: true
    })
    expect(req.destroyed).toBe(false)
    req.destroy()
  })
})

describe('public health response redaction', () => {
  it('does not expose the local database path on /api/health', async () => {
    const router = fakeRouter()
    const captured = []
    registerMeta(router, {
      sendJson: (_res, status, payload) => captured.push({ status, payload }),
      getAllRiskPoints: () => [],
      getLecConfig: () => ({}),
      getAiConfig: () => ({}),
      getAllAccidents: () => [],
      summarizeAccimapValidation: () => ({}),
      databasePath: 'C:/Users/secret-local-user/S4J/server/data/private.sqlite',
      capabilities: ['accidents'],
      getPythonSidecarStatus: async () => ({ state: 'stopped' })
    })
    const handler = router.routes.get('GET /api/health')
    await handler({}, {}, new URL('http://localhost/api/health'))
    expect(captured).toHaveLength(1)
    expect(captured[0].status).toBe(200)
    expect(captured[0].payload).not.toHaveProperty('databasePath')
    expect(captured[0].payload.databaseConfigured).toBe(true)
    expect(JSON.stringify(captured[0].payload)).not.toContain('secret-local-user')
  })
})

describe('report import error contract', () => {
  it('returns a readable 400 instead of a 500 when report parsing fails', async () => {
    const router = fakeRouter()
    const captured = []
    registerReports(router, {
      sendJson: (_res, status, payload) => captured.push({ status, payload }),
      readJsonBody,
      createReportImportResponse: async () => { throw new Error('internal parser detail that must not leak') },
      logAiRun: () => {}
    })
    const handler = router.routes.get('POST /api/reports/parse')
    await handler(readableJson({}), {}, new URL('http://localhost/api/reports/parse'))
    expect(captured).toHaveLength(1)
    expect(captured[0].status).toBe(400)
    expect(captured[0].payload.code).toBe('REPORT_PARSE_FAILED')
    expect(captured[0].payload.message).toContain('事故报告解析失败')
    expect(captured[0].payload.message).not.toContain('internal parser detail')
  })
})

describe('background job rejection handling', () => {
  it('consumes failed special-gas analysis promises so a missing Python runtime cannot crash the process', async () => {
    const router = fakeRouter()
    const captured = []
    registerSpecialGas(router, {
      specialGasService: {
        startAnalysis: () => ({ runId: 'run-1', promise: Promise.reject(new Error('spawn python ENOENT')) })
      },
      sendJson: (_res, status, payload) => captured.push({ status, payload }),
      readJsonBody,
      sendAttachment: () => {},
      audit: null
    })
    const handler = router.routes.get('POST /api/domains/special-gas/analysis-runs')
    const req = readableJson({ scenarioId: 'scenario-1' })
    req.auth = { user: { id: 'u-1', username: 'tester', permissions: ['analysis.run'] } }
    await handler(req, {}, new URL('http://localhost/api/domains/special-gas/analysis-runs'), {})
    await new Promise((resolve) => setImmediate(resolve))
    expect(captured).toHaveLength(1)
    expect(captured[0]).toMatchObject({ status: 202, payload: { run: { id: 'run-1', status: 'running' } } })
  })
})

describe('degraded deep verification metadata', () => {
  it('reports node fallback honestly when Python semantic retrieval is unavailable', async () => {
    const accident = {
      id: 28,
      事故名称: '反应釜超压爆炸事故',
      事故类型: '爆炸',
      时间: '2024.06.01',
      工艺设备: '反应釜',
      工艺操作: '升温',
      直接原因: '加热过快；安全阀失效',
      间接原因: '培训不到位；隐患排查流于形式',
      死亡人数: 2,
      受伤人数: 3,
      accimapCauses: [29, 15]
    }
    const other = { ...accident, id: 29, 事故名称: '反应釜安全阀失效事故' }
    const partialRetrieval = {
      status: 'partial',
      method: 'bm25+structured',
      scoreKind: 'ranking-score',
      items: [],
      limitations: ['SBERT 服务暂不可用，当前排序已降级为 BM25 和结构化特征。']
    }
    const base = await buildBaseBundle(accident, {
      accidents: [accident, other],
      retrieveSimilarCases: async () => partialRetrieval,
      simulationSeed: 20260713
    })
    const deep = await buildDeepVerifiedBundle(base, accident, {
      accidents: [accident, other],
      runPythonService: () => { throw new Error('spawn python ENOENT') },
      retrieveSimilarCases: async () => partialRetrieval
    })
    expect(deep.deepVerification.status).toBe('partial')
    expect(deep.deepVerification.source).toBe('node')
    expect(deep.deepVerification.message).toContain('降级')
    expect(deep.deepVerification.message).not.toContain('已执行')
    expect(deep.trace.source).toBe('node')
    expect(deep.meta.source).toBe('node')
  })
})

describe('HTTP error contract integration', () => {
  it('serves readable 4xx codes for invalid/oversize request bodies and keeps database path private', async () => {
    const dir = tempDir('s4j-http-error-contract-')
    const port = 37000 + Math.floor(Math.random() * 500)
    const child = spawn(process.execPath, [path.join(process.cwd(), 'server', 'index.js')], {
      cwd: process.cwd(),
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        S4J_LOCAL_MODE: 'true',
        S4J_BACKEND_PORT: String(port),
        S4J_DB_PATH: path.join(dir, 'audit.sqlite'),
        S4J_DATA_DIR: path.join(dir, 'runtime'),
        S4J_WORKSPACE_SNAPSHOT_PATH: path.join(dir, 'workspace', 'accidents.json'),
        S4J_GOLD_CASE_QUEUE_PATH: path.join(dir, 'workspace', 'gold-case-queue.json'),
        S4J_GOLD_CASE_LABELS_PATH: path.join(dir, 'workspace', 'gold-case-labels.json'),
        S4J_SOURCE_BACKED_DRAFTS_PATH: path.join(dir, 'workspace', 'source-backed-drafts.json'),
        S4J_VALIDATION_SNAPSHOT_ROOT: path.join(dir, 'runtime', 'validation-snapshots'),
        S4J_VALIDATION_WORK_ROOT: path.join(dir, 'runtime', 'validation-work'),
        S4J_VALIDATION_REPORT_ROOT: path.join(dir, 'runtime', 'validation-reports'),
        S4J_ANALYSIS_PREWARM_LIMIT: '0',
        S4J_PYTHON_TRANSPORT: 'legacy-stdio',
        S4J_MASTER_KEY: 'test-master-key-for-http-contract',
        AGENT_ENABLED: '0'
      }
    })
    let cookie = ''
    try {
      const base = `http://127.0.0.1:${port}`
      let healthy = false
      for (let index = 0; index < 80; index += 1) {
        try {
          const response = await fetch(`${base}/api/health`)
          if (response.ok) {
            healthy = true
            const payload = await response.json()
            expect(payload).not.toHaveProperty('databasePath')
            expect(payload.databaseConfigured).toBe(true)
            expect(response.headers.get('x-content-type-options')).toBe('nosniff')
            expect(response.headers.get('content-security-policy')).toContain("default-src 'self'")
            break
          }
        } catch {
          // server still starting
        }
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
      expect(healthy).toBe(true)

      const meResponse = await fetch(`${base}/api/auth/me`)
      const me = await meResponse.json()
      cookie = String(meResponse.headers.get('set-cookie') || '').split(';')[0]
      const csrf = me.csrfToken
      const post = (body, headers = {}) => fetch(`${base}/api/reports/parse`, {
        method: 'POST',
        headers: { Cookie: cookie, 'X-CSRF-Token': csrf, ...headers },
        body
      })

      const badJson = await post('{bad', { 'Content-Type': 'application/json' })
      expect(badJson.status).toBe(400)
      expect(await badJson.json()).toMatchObject({ code: 'INVALID_JSON' })

      const oversize = await post(JSON.stringify({ reportText: 'x'.repeat(1100000) }), { 'Content-Type': 'application/json' })
      expect(oversize.status).toBe(413)
      expect(await oversize.json()).toMatchObject({ code: 'BODY_TOO_LARGE' })

      const empty = await post(JSON.stringify({}), { 'Content-Type': 'application/json' })
      expect(empty.status).toBe(400)
      expect(await empty.json()).toMatchObject({ code: 'REPORT_PARSE_FAILED' })
    } finally {
      if (!child.killed) child.kill('SIGKILL')
      await new Promise((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) resolve()
        else child.once('exit', resolve)
        setTimeout(resolve, 2000)
      })
    }
  }, 40000)
})
