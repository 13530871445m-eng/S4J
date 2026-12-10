/**
 * 限流中间件：内存 Map + 滑动窗口
 * 用法：const limiter = createRateLimiter({ windowMs: 60000, max: 5 })
 *       limiter(req, res, next) 或在原生 HTTP 中 limiter(req, res)
 */
export function createRateLimiter({ windowMs = 60000, max = 5, keyFn, message } = {}) {
  const hits = new Map() // key -> array of timestamps
  return function rateLimit(req, res, next) {
    const key = keyFn ? keyFn(req) : (req.socket?.remoteAddress || 'unknown')
    const now = Date.now()
    let timestamps = hits.get(key) || []
    // 清理窗口外的时间戳
    timestamps = timestamps.filter((ts) => now - ts < windowMs)
    if (timestamps.length >= max) {
      // 超限
      if (res.setHeader) {
        res.setHeader('Retry-After', Math.ceil(windowMs / 1000))
      }
      if (typeof next === 'function') {
        // Express 风格
        res.statusCode = 429
        res.end(JSON.stringify({ error: message || 'Too Many Requests', retryAfter: Math.ceil(windowMs / 1000) }))
        return
      }
      res.statusCode = 429
      if (typeof res.end === 'function') {
        res.end(JSON.stringify({ error: message || 'Too Many Requests', retryAfter: Math.ceil(windowMs / 1000) }))
      }
      return
    }
    timestamps.push(now)
    hits.set(key, timestamps)
    if (typeof next === 'function') next()
  }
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
    const userId = req.auth?.user?.id
      || req.headers?.['x-user-id']
      || ''
    if (userId) return `user:${userId}`
    return `ip:${req.socket?.remoteAddress || 'unknown'}`
  },
  message: '分析请求过于频繁'
})
