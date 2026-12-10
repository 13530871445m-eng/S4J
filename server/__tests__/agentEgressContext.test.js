import { describe, expect, it } from 'vitest'
import { sanitizeForProvider } from '../services/agent/egressSanitizer.js'
import { createContextBuilder } from '../services/agent/contextBuilder.js'
import { AgentError, AGENT_ERROR_CODES } from '../services/agent/errors.js'

describe('egress sanitizer', () => {
  it('redacts organization, exact location, urls, and credentials for cloud mode', () => {
    const output = sanitizeForProvider({
      事故名称: '某事故',
      涉事单位: '甲公司',
      省份: '湖北',
      网址: 'https://internal/a',
      authorization: 'Bearer secret',
      直接原因: '阀门失效'
    }, { mode: 'cloud-redacted' })
    expect(output).toEqual({
      事故名称: '某事故',
      涉事单位: '[REDACTED_ORGANIZATION]',
      省份: '[REDACTED_LOCATION]',
      网址: '[REDACTED_URL]',
      authorization: '[REDACTED_SECRET]',
      直接原因: '阀门失效'
    })
  })

  it('preserves accident ids and evidence refs', () => {
    const output = sanitizeForProvider({
      accidentId: 28,
      evidenceRef: 'case:28:直接原因',
      sourceRef: 'source:gb6441'
    }, { mode: 'cloud-redacted' })
    expect(output).toEqual({
      accidentId: 28,
      evidenceRef: 'case:28:直接原因',
      sourceRef: 'source:gb6441'
    })
  })

  it('redacts person names and detailed addresses', () => {
    const output = sanitizeForProvider({
      姓名: '张三',
      责任人: '李四',
      详细地址: '湖北省武汉市某路 123 号',
      市: '武汉市'
    }, { mode: 'cloud-redacted' })
    expect(output).toEqual({
      姓名: '[REDACTED_PERSON]',
      责任人: '[REDACTED_PERSON]',
      详细地址: '[REDACTED_LOCATION]',
      市: '[REDACTED_LOCATION]'
    })
  })

  it('recursively redacts nested objects and arrays', () => {
    const output = sanitizeForProvider({
      level1: { 涉事单位: '甲公司', safe: 'ok' },
      list: [{ authorization: 'Bearer x' }, { name: 'keep' }]
    }, { mode: 'cloud-redacted' })
    expect(output).toEqual({
      level1: { 涉事单位: '[REDACTED_ORGANIZATION]', safe: 'ok' },
      list: [{ authorization: '[REDACTED_SECRET]' }, { name: 'keep' }]
    })
  })

  it('preserves data in local-raw mode without redaction', () => {
    const output = sanitizeForProvider({ 涉事单位: '甲公司', authorization: 'Bearer x' }, { mode: 'local-raw' })
    expect(output).toEqual({ 涉事单位: '甲公司', authorization: 'Bearer x' })
  })

  it('blocks cloud calls in cloud-blocked mode', () => {
    let caught = null
    try {
      sanitizeForProvider({ text: 'x' }, { mode: 'cloud-blocked' })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(AgentError)
    expect(caught.code).toBe(AGENT_ERROR_CODES.EGRESS_BLOCKED)
  })

  it('handles string values by redacting embedded secrets in known fields', () => {
    const output = sanitizeForProvider({ apiKey: 'sk-123456', note: '普通说明' }, { mode: 'cloud-redacted' })
    expect(output.apiKey).toBe('[REDACTED_SECRET]')
    expect(output.note).toBe('普通说明')
  })
})

describe('context builder', () => {
  function makeBuilder({ maxContextTokens = 8000 } = {}) {
    return createContextBuilder({
      sessions: {
        listMessages: (sessionId) => messageStore[sessionId] || []
      },
      retrieve: async () => ({ items: [], summary: '' }),
      tokenEstimator: (text) => Math.ceil(String(text).length / 4),
      maxContextTokens
    })
  }

  let messageStore
  function resetMessages() {
    messageStore = {
      'sess-1': Array.from({ length: 20 }, (_, i) => ({
        id: `m-${i + 1}`,
        sessionId: 'sess-1',
        sequence: i + 1,
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: { text: `历史消息 ${i + 1}，用于测试上下文窗口裁剪。` },
        tokenCount: 12,
        createdAt: new Date(i * 1000).toISOString()
      }))
    }
  }

  it('keeps the latest user message, system rules, active context, and answer reserve', async () => {
    resetMessages()
    const builder = makeBuilder({ maxContextTokens: 400 })
    const result = await builder.build({
      sessionId: 'sess-1',
      userMessage: { role: 'user', content: { text: '分析事故 28 的根因' } },
      activeContext: { accidentId: 28 },
      providerCapabilities: { maxContextTokens: 400 },
      egressMode: 'cloud-redacted',
      systemRules: [{ role: 'system', content: { text: '你是安全分析助手。' } }]
    })
    const lastMessage = result.messages.at(-1)
    expect(lastMessage.role).toBe('user')
    expect(lastMessage.content.text).toContain('分析事故 28 的根因')
    const systemMessage = result.messages.find((m) => m.role === 'system')
    expect(systemMessage).toBeDefined()
    expect(result.activeContext).toEqual({ accidentId: 28 })
    expect(result.budget.answerReserveTokens).toBe(4096)
    expect(result.budget.maxContextTokens).toBeLessThanOrEqual(400)
    expect(result.budget.toolBudgetTokens).toBeLessThanOrEqual(Math.floor(400 * 0.25))
  })

  it('emits a deterministic rolling summary for dropped older messages', async () => {
    resetMessages()
    const builder = makeBuilder({ maxContextTokens: 300 })
    const result = await builder.build({
      sessionId: 'sess-1',
      userMessage: { role: 'user', content: { text: '继续' } },
      activeContext: {},
      providerCapabilities: { maxContextTokens: 300 },
      egressMode: 'cloud-redacted'
    })
    const summary = result.messages.find((m) => m.role === 'system' && m.content.summary)
    expect(summary).toBeDefined()
    expect(typeof summary.content.summary).toBe('string')
    expect(summary.content.summary.length).toBeGreaterThan(0)
  })

  it('applies egress sanitization to historical messages in cloud mode', async () => {
    messageStore = {
      'sess-1': [{
        id: 'm-1', sessionId: 'sess-1', sequence: 1, role: 'user',
        content: { text: '查询', 涉事单位: '甲公司' }, tokenCount: 8, createdAt: new Date().toISOString()
      }]
    }
    const builder = makeBuilder({ maxContextTokens: 4000 })
    const result = await builder.build({
      sessionId: 'sess-1',
      userMessage: { role: 'user', content: { text: '继续' } },
      activeContext: {},
      providerCapabilities: { maxContextTokens: 4000 },
      egressMode: 'cloud-redacted'
    })
    const leaked = result.messages.find((m) => m.content && m.content.涉事单位 === '甲公司')
    expect(leaked).toBeUndefined()
    const sanitized = result.messages.find((m) => m.content && m.content.涉事单位 === '[REDACTED_ORGANIZATION]')
    expect(sanitized).toBeDefined()
  })
})
