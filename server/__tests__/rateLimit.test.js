import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { analysisRateLimiter, createRateLimiter } from '../middleware/rateLimit.js'

function createMockReq(remoteAddress = '127.0.0.1') {
  return { socket: { remoteAddress } }
}

function createMockRes() {
  const headers = {}
  return {
    statusCode: 200,
    headers,
    setHeader(name, value) {
      headers[name] = value
    },
    end: vi.fn(function (body) {
      this._body = body
    })
  }
}

describe('createRateLimiter 限流中间件', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('未超限时应调用 next() 放行', () => {
    const limiter = createRateLimiter({ windowMs: 60000, max: 5 })
    const req = createMockReq('10.0.0.1')
    const res = createMockRes()
    const next = vi.fn()

    limiter(req, res, next)

    expect(next).toHaveBeenCalledTimes(1)
    expect(res.statusCode).toBe(200)
    expect(res.end).not.toHaveBeenCalled()
  })

  it('超限时应返回 429 并设置 Retry-After 头', () => {
    const limiter = createRateLimiter({ windowMs: 60000, max: 2 })
    const next = vi.fn()

    // 前两次放行
    for (let i = 0; i < 2; i++) {
      limiter(createMockReq('10.0.0.2'), createMockRes(), next)
    }
    expect(next).toHaveBeenCalledTimes(2)

    // 第三次超限
    const blockedRes = createMockRes()
    limiter(createMockReq('10.0.0.2'), blockedRes, next)

    expect(blockedRes.statusCode).toBe(429)
    expect(blockedRes.headers['Retry-After']).toBe(60)
    expect(blockedRes.end).toHaveBeenCalledTimes(1)
    const body = JSON.parse(blockedRes.end.mock.calls[0][0])
    expect(body.error).toBe('Too Many Requests')
    expect(body.retryAfter).toBe(60)
    // 超限后不应再调用 next
    expect(next).toHaveBeenCalledTimes(2)
  })

  it('原生 HTTP 模式（不传 next）超限时也应返回 429', () => {
    const limiter = createRateLimiter({ windowMs: 30000, max: 1, message: '请求过于频繁' })
    limiter(createMockReq('10.0.0.3'), createMockRes())
    const blockedRes = createMockRes()
    limiter(createMockReq('10.0.0.3'), blockedRes)

    expect(blockedRes.statusCode).toBe(429)
    expect(blockedRes.headers['Retry-After']).toBe(30)
    const body = JSON.parse(blockedRes.end.mock.calls[0][0])
    expect(body.error).toBe('请求过于频繁')
  })

  it('窗口过期后计数应重置', () => {
    const limiter = createRateLimiter({ windowMs: 10000, max: 2 })
    const next = vi.fn()

    // 用满配额
    limiter(createMockReq('10.0.0.4'), createMockRes(), next)
    limiter(createMockReq('10.0.0.4'), createMockRes(), next)
    expect(next).toHaveBeenCalledTimes(2)

    // 超限一次
    const blockedRes = createMockRes()
    limiter(createMockReq('10.0.0.4'), blockedRes, next)
    expect(blockedRes.statusCode).toBe(429)

    // 前进 11 秒，窗口过期
    vi.advanceTimersByTime(11000)

    // 应再次放行
    const afterResetRes = createMockRes()
    limiter(createMockReq('10.0.0.4'), afterResetRes, next)
    expect(afterResetRes.statusCode).toBe(200)
    expect(next).toHaveBeenCalledTimes(3)
  })

  it('不同 key 应独立计数', () => {
    const limiter = createRateLimiter({ windowMs: 60000, max: 1 })
    const next = vi.fn()

    // IP A 用满配额
    limiter(createMockReq('10.0.0.10'), createMockRes(), next)
    // IP A 再次请求应被限流
    const blockedA = createMockRes()
    limiter(createMockReq('10.0.0.10'), blockedA, next)
    expect(blockedA.statusCode).toBe(429)

    // IP B 首次请求应放行
    const allowedB = createMockRes()
    limiter(createMockReq('10.0.0.11'), allowedB, next)
    expect(allowedB.statusCode).toBe(200)
    expect(next).toHaveBeenCalledTimes(2)
  })

  it('自定义 keyFn 应基于业务标识限流', () => {
    const limiter = createRateLimiter({
      windowMs: 60000,
      max: 1,
      keyFn: (req) => `user:${req.userId}`
    })
    const next = vi.fn()

    limiter({ userId: 'u-1' }, createMockRes(), next)
    const blocked = createMockRes()
    limiter({ userId: 'u-1' }, blocked, next)
    expect(blocked.statusCode).toBe(429)

    // 同 IP 但不同用户应放行
    const other = createMockRes()
    limiter({ userId: 'u-2' }, other, next)
    expect(other.statusCode).toBe(200)
    expect(next).toHaveBeenCalledTimes(2)
  })

  it('429 响应应携带规范 JSON Content-Type、CORS 安全头与标准错误码', () => {
    const limiter = createRateLimiter({ windowMs: 60000, max: 1, message: '限流测试' })
    limiter(createMockReq('10.0.0.20'), createMockRes(), vi.fn())
    const blocked = createMockRes()
    limiter(createMockReq('10.0.0.20'), blocked, vi.fn())

    expect(blocked.statusCode).toBe(429)
    expect(blocked.headers['Content-Type']).toBe('application/json; charset=utf-8')
    expect(blocked.headers['Cache-Control']).toBe('no-store')
    expect(blocked.headers['Access-Control-Allow-Methods']).toContain('GET')
    expect(blocked.headers['X-Content-Type-Options']).toBe('nosniff')
    const body = JSON.parse(blocked.end.mock.calls[0][0])
    expect(body).toMatchObject({ code: 'RATE_LIMITED', error: '限流测试', message: '限流测试', retryAfter: 60 })
  })

  it('窗口过期后自动清理空闲桶防止 Map 内存泄漏', () => {
    const limiter = createRateLimiter({ windowMs: 10000, max: 2 })
    for (let i = 0; i < 15; i++) {
      limiter(createMockReq(`10.0.1.${i}`), createMockRes(), vi.fn())
    }
    expect(limiter.bucketCount()).toBe(15)

    vi.advanceTimersByTime(11000)
    limiter(createMockReq('10.0.2.1'), createMockRes(), vi.fn())
    expect(limiter.bucketCount()).toBe(1)
  })

  it('analysisRateLimiter 不信任伪造的 x-user-id 请求头', () => {
    const ip = '10.99.99.99'
    const next = vi.fn()
    for (let i = 0; i < 30; i++) {
      analysisRateLimiter({
        socket: { remoteAddress: ip },
        headers: { 'x-user-id': `spoofed-user-${i}` }
      }, createMockRes(), next)
    }
    expect(next).toHaveBeenCalledTimes(30)

    const blocked = createMockRes()
    analysisRateLimiter({
      socket: { remoteAddress: ip },
      headers: { 'x-user-id': 'spoofed-user-new' }
    }, blocked, next)
    expect(blocked.statusCode).toBe(429)
  })
})
