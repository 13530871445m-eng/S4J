import { corsHeaders } from '../httpUtils.js'

const DEFAULT_MAX_BUCKETS = 10000

/**
 * 限流中间件：内存 Map + 滑动窗口 + 过期桶清理
 * 用法：const limiter = createRateLimiter({ windowMs: 60000, max: 5 })
 *       limiter(req, res, next) 或在原生 HTTP 中 limiter(req, res)
 */
export function createRateLimiter({
  windowMs = 60000,
  max = 5,
  keyFn,
  message,
  maxBuckets = DEFAULT_MAX_BUCKETS
} = {}) {
  const hits = new Map() // key -> array of timestamps
  let lastCleanupAt = Date.now()

  function cleanupExpired(now = Date.now()) {
    for (const [bucketKey, timestamps] of hits.entries()) {
      const active = timestamps.filter((ts) => now - ts < windowMs)
      if (active.length === 0) {
        hits.delete(bucketKey)
      } else if (active.length !== timestamps.length) {
        hits.set(bucketKey, active)
      }
    }
    lastCleanupAt = now
  }

  function evictOverflowIfNeeded() {
    while (hits.size > maxBuckets) {
      const oldestKey = hits.keys().next().value
      if (oldestKey === undefined) break
      hits.delete(oldestKey)
    }
  }

  function rateLimit(req, res, next) {
    const now = Date.now()
    if (now - lastCleanupAt >= windowMs || hits.size > maxBuckets) {
      cleanupExpired(now)
    }

    const key = keyFn ? keyFn(req) : (req.socket?.remoteAddress || 'unknown')
    let timestamps = hits.get(key) || []
    timestamps = timestamps.filter((ts) => now - ts < windowMs)

    if (timestamps.length >= max) {
      hits.set(key, timestamps)
      const retryAfter = Math.ceil(windowMs / 1000)
      const errorMessage = message || 'Too Many Requests'
      const headers = {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Retry-After': retryAfter,
        ...corsHeaders()
      }
      if (typeof res.setHeader === 'function') {
        for (const [name, value] of Object.entries(headers)) {
          res.setHeader(name, value)
        }
      }
      res.statusCode = 429
      if (typeof res.end === 'function') {
        res.end(JSON.stringify({
          code: 'RATE_LIMITED',
          error: errorMessage,
          message: errorMessage,
          retryAfter
        }))
      }
      return
    }

    timestamps.push(now)
    hits.delete(key)
    hits.set(key, timestamps)
    evictOverflowIfNeeded()
    if (typeof next === 'function') next()
  }

  rateLimit.cleanup = cleanupExpired
  rateLimit.bucketCount = () => hits.size
  return rateLimit
}

export const loginRateLimiter = createRateLimiter({
  windowMs: 60000,
  max: 5,
  message: '登录请求过于频繁'
})

export const recoveryRateLimiter = createRateLimiter({
  windowMs: 60000,
  max: 5,
  message: '找回密码请求过于频繁'
})

export const analysisRateLimiter = createRateLimiter({
  windowMs: 60000,
  max: 30,
  keyFn: (req) => {
    const userId = req.auth?.user?.id || ''
    if (userId) return `user:${userId}`
    return `ip:${req.socket?.remoteAddress || 'unknown'}`
  },
  message: '分析请求过于频繁'
})
