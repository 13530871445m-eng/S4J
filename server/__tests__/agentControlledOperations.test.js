import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import { initializeAgentSchema } from '../services/agent/schema.js'
import { createConfirmationRepository } from '../services/agent/confirmationRepository.js'
import { createArtifactRepository } from '../services/agent/artifactRepository.js'
import { createUiIntentRegistry } from '../services/agent/uiIntentRegistry.js'
import { createToolExecutor } from '../services/agent/toolExecutor.js'
import { createToolRegistry } from '../services/agent/toolRegistry.js'
import { WRITE_EXECUTION, registerWriteTools } from '../services/agent/tools/writeTools.js'
import { ok } from '../services/agent/tools/toolHelpers.js'
import { AGENT_ERROR_CODES } from '../services/agent/errors.js'
import { createAgentSessionRepository } from '../services/agent/sessionRepository.js'

function makeDb() {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON; CREATE TABLE users (id TEXT PRIMARY KEY);')
  db.prepare('INSERT INTO users (id) VALUES (?)').run('user-1')
  initializeAgentSchema(db)
  return db
}

// 用 session 仓库正确落库（补齐所有 NOT NULL 列，规避外键约束）。
function seedRun(db, { runId = 'run-1', sessionId = 'sess-1' } = {}) {
  const repo = createAgentSessionRepository(db, { randomUUID: () => 'RUN-UUID', now: () => '2026-08-04T00:00:00Z' })
  const session = repo.createSession({ userId: 'user-1', title: 't', activeContext: {}, providerSnapshot: {} })
  const run = repo.createRun({ sessionId: session.id, userMessageId: 'msg-1', providerId: 'mock', modelId: 'mock-1', mode: 'standard' })
  return { session, run, repo }
}

function makeSessions() {
  const events = []
  return {
    events,
    appendEvent: vi.fn((runId, eventType, payload) => {
      const entry = { runId, sequence: events.length + 1, eventType, payload, createdAt: '2026-08-04T00:00:00Z' }
      events.push(entry)
      return entry
    })
  }
}

function makeAudit() {
  return { write: vi.fn(() => ({})) }
}

// 断言抛出的 AgentError 具有指定错误码（toThrowError 只匹配 message，故用 code 逐个校验）。
function expectCode(fn, code) {
  let err
  try { fn() } catch (e) { err = e }
  expect(err).toBeInstanceOf(Error)
  expect(err.code).toBe(code)
}

function makePolicy(perm = 'report.export') {
  return {
    authorizeOrThrow: vi.fn(({ toolName }) => ({
      allowed: true,
      requiresConfirmation: true,
      reason: null,
      tool: { name: toolName, permission: perm, risk: 'write', version: '1.0.0' },
      decidedAt: '2026-08-04T00:00:00Z'
    }))
  }
}

const run = { id: 'run-1', sessionId: 'sess-1' }
const user = { id: 'user-1', permissions: ['agent.use', 'report.export'] }

describe('Phase 4 confirmation repository (一次性确认 + 幂等)', () => {
  it('creates a pending confirmation and consumes it exactly once', () => {
    const db = makeDb()
    const { run } = seedRun(db)
    const repo = createConfirmationRepository(db, { randomUUID: () => 'conf-1', now: () => '2026-08-04T00:00:00Z' })
    const conf = repo.create({
      runId: run.id, toolCallId: 'call-1', userId: 'user-1', toolName: 'report_generate',
      inputHash: 'abc', argumentSummary: 'accidentId=28', impact: '生成报告', risk: 'write', args: { accidentId: 28 }
    })
    expect(conf.status).toBe('pending')
    expect(conf.token).toBeTruthy()

    const consumed = repo.consume({ id: 'conf-1', userId: 'user-1', token: conf.token })
    expect(consumed.status).toBe('consumed')

    // 二次消费 → 重放，拒绝
    expectCode(() => repo.consume({ id: 'conf-1', userId: 'user-1', token: conf.token }), AGENT_ERROR_CODES.CONFIRMATION_REPLAYED)
  })

  it('rejects an invalid token and an expired confirmation', () => {
    const db = makeDb()
    const { run } = seedRun(db)
    let n = 0
    const repo = createConfirmationRepository(db, { randomUUID: () => `conf-${++n}`, now: () => '2026-08-04T00:00:00Z' })
    const conf = repo.create({ runId: run.id, toolCallId: 'call-1', userId: 'user-1', toolName: 'report_generate', impact: 'x', risk: 'write' })
    expectCode(() => repo.consume({ id: conf.id, userId: 'user-1', token: 'wrong-token' }), AGENT_ERROR_CODES.CONFIRMATION_REPLAYED)

    const expired = repo.create({ runId: run.id, toolCallId: 'call-2', userId: 'user-1', toolName: 'report_generate', impact: 'x', risk: 'write', expiresAtMs: Date.parse('2026-08-04T00:00:00Z') - 1000 })
    expectCode(() => repo.consume({ id: expired.id, userId: 'user-1', token: expired.token }), AGENT_ERROR_CODES.CONFIRMATION_EXPIRED)
  })

  it('rejects a confirmation owned by another user', () => {
    const db = makeDb()
    const { run } = seedRun(db)
    const repo = createConfirmationRepository(db, { randomUUID: () => 'conf-3', now: () => '2026-08-04T00:00:00Z' })
    const conf = repo.create({ runId: run.id, toolCallId: 'call-1', userId: 'user-1', toolName: 'report_generate', impact: 'x', risk: 'write' })
    expectCode(() => repo.consume({ id: 'conf-3', userId: 'user-2', token: conf.token }), AGENT_ERROR_CODES.SESSION_FORBIDDEN)
  })
})

describe('Phase 4 artifact repository (制品持久化 + 所有权)', () => {
  it('persists an artifact and returns a downloadable blob', () => {
    const db = makeDb()
    const { run } = seedRun(db)

    const store = new Map()
    const repo = createArtifactRepository(db, {
      storage: {
        save: (id, data) => store.set(id, data),
        read: (path) => store.get(path.replace(/^artifact:/, '')),
        delete: (id) => store.delete(id)
      },
      randomUUID: () => 'art-1',
      now: () => '2026-08-04T00:00:00Z'
    })
    const artifact = repo.create({ runId: run.id, kind: 'report', mimeType: 'application/pdf', data: Buffer.from('%PDF-1.4'), metadata: { intent: 'artifact.report' } })
    expect(artifact.kind).toBe('report')
    expect(artifact.size).toBe(8)

    const owned = repo.getOwnedArtifact('art-1', 'user-1')
    expect(owned.id).toBe('art-1')

    const downloaded = repo.download('art-1')
    expect(downloaded.data).toEqual(Buffer.from('%PDF-1.4'))

    // 越权访问 → 拒绝
    expectCode(() => repo.getOwnedArtifact('art-1', 'user-2'), AGENT_ERROR_CODES.SESSION_FORBIDDEN)
  })
})

describe('Phase 4 UI intent registry (白名单)', () => {
  it('only returns registered intents and strips unknown ones', () => {
    const registry = createUiIntentRegistry()
    expect(registry.isRegistered('artifact.report')).toBe(true)
    expect(registry.isRegistered('evil.action')).toBe(false)

    const filtered = registry.filter(['artifact.report', 'workbench.dispatch', 'evil.action'])
    expect(filtered.map((i) => i.id)).toEqual(['artifact.report', 'workbench.dispatch'])
    expect(filtered[0].label).toBe('分析报告')
    expect(filtered[0].whitelisted).toBe(true)
  })
})

describe('Phase 4 executor confirmation gating + artifact persistence', () => {
  it('returns needs_confirmation for a write tool without a token, then executes on confirmation', async () => {
    const db = makeDb()
    const { run: seededRun } = seedRun(db)
    const registry = createToolRegistry()
    const handler = vi.fn(async () => ok(
      { ok: true },
      {
        artifacts: [{ kind: 'report', mimeType: 'application/pdf', data: Buffer.from('%PDF'), metadata: { intent: 'artifact.report' } }],
        uiIntents: ['artifact.report']
      }
    ))

    registry.register({
      name: 'report_generate', version: '1.0.0', description: '生成报告', permission: 'report.export', risk: 'write',
      inputSchema: { type: 'object', properties: { accidentId: { type: 'integer' } }, required: ['accidentId'], additionalProperties: false },
      outputSchema: { type: 'object' }, execution: WRITE_EXECUTION, confirmation: 'always', egress: 'local-only', availability: 'production',
      handler
    })

    const confirmations = createConfirmationRepository(db, { randomUUID: () => 'conf-1', now: () => '2026-08-04T00:00:00Z' })
    const store = new Map()
    const artifacts = createArtifactRepository(db, {
      storage: { save: (id, d) => store.set(id, d), read: (p) => store.get(p.replace(/^artifact:/, '')), delete: (id) => store.delete(id) },
      randomUUID: () => 'art-1', now: () => '2026-08-04T00:00:00Z'
    })
    const executor = createToolExecutor({
      registry, policy: makePolicy(), sessions: makeSessions(), audit: makeAudit(),
      confirmations, artifacts, now: () => '2026-08-04T00:00:00Z'
    })

    // 第一步：无 token → 挂起，不执行领域操作
    const pending = await executor.execute({
      run: seededRun, user, call: { id: 'call-1', toolName: 'report_generate', args: { accidentId: 28 } },
      allowedTools: ['report_generate'], signal: new AbortController().signal, budget: {}
    })
    expect(pending.result.status).toBe('needs_confirmation')
    expect(handler).not.toHaveBeenCalled()

    // 第二步：携带一次性 token → 消费并执行 + 制品持久化
    const accepted = await executor.execute({
      run: seededRun, user,
      call: { id: 'call-1', toolName: 'report_generate', args: { accidentId: 28 }, confirmationId: 'conf-1', confirmationToken: pending.result.confirmation.token },
      allowedTools: ['report_generate'], signal: new AbortController().signal, budget: {}
    })
    expect(accepted.result.status).toBe('success')
    expect(handler).toHaveBeenCalledTimes(1)
    expect(accepted.result.artifacts[0].id).toBe('art-1')

    // 第三步：token 已消费 → 重放被拒绝
    const replay = await executor.execute({
      run: seededRun, user,
      call: { id: 'call-1', toolName: 'report_generate', args: { accidentId: 28 }, confirmationId: 'conf-1', confirmationToken: pending.result.confirmation.token },
      allowedTools: ['report_generate'], signal: new AbortController().signal, budget: {}
    })
    expect(replay.result.status).toBe('unavailable')
    expect(replay.result.error.code).toBe(AGENT_ERROR_CODES.CONFIRMATION_REPLAYED)
    expect(handler).toHaveBeenCalledTimes(1)
  })
})

describe('Phase 4 write tools registration', () => {
  it('registers all three write tools with confirmation=always', () => {
    const registry = createToolRegistry()
    const deps = {
      dispatchWorkbench: vi.fn(async () => ({ applied: true })),
      generateReport: vi.fn(async () => Buffer.from('doc')),
      specialGasAction: vi.fn(async () => ({ applied: true })),
      resolveAccidentReference: vi.fn(async () => ({ accident: { id: 1 } }))
    }
    registerWriteTools(registry, deps)
    for (const name of ['workbench_dispatch', 'report_generate', 'special_gas_action']) {
      const tool = registry.get(name)
      expect(tool).toBeTruthy()
      expect(tool.confirmation).toBe('always')
      expect(['write', 'critical']).toContain(tool.risk)
    }
  })
})