const runtimeCache = new Map()
const DEFAULT_CACHE_TTL = 5 * 60 * 1000

const now = () => {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
  return Date.now()
}

export function clearCache() {
  runtimeCache.clear()
}

export function clearAlgorithmRuntimeCache() {
  runtimeCache.clear()
}

function getCachedValue(cacheKey) {
  if (!cacheKey) return null
  const entry = runtimeCache.get(cacheKey)
  if (!entry) return null
  if (Date.now() >= entry.expiresAt) {
    runtimeCache.delete(cacheKey)
    return null
  }
  return entry.value
}

function setCachedValue(cacheKey, value, ttl = DEFAULT_CACHE_TTL) {
  if (!cacheKey) return
  runtimeCache.set(cacheKey, {
    value,
    expiresAt: Date.now() + ttl
  })
}

export function withTimeout(task, timeoutMs = 5000, message = 'Algorithm task timed out') {
  const normalizedTimeout = Number(timeoutMs)
  if (!Number.isFinite(normalizedTimeout) || normalizedTimeout <= 0) {
    return Promise.resolve(task)
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(message))
    }, normalizedTimeout)

    Promise.resolve(task)
      .then(resolve)
      .catch(reject)
      .finally(() => clearTimeout(timer))
  })
}

export async function runAlgorithmTask({
  cacheKey = '',
  timeoutMs = 5000,
  task,
  fallback = null,
  source = 'backend'
} = {}) {
  const cachedValue = getCachedValue(cacheKey)
  if (cachedValue) {
    return {
      ...cachedValue,
      cached: true,
      elapsedMs: 0
    }
  }

  const startedAt = now()

  try {
    const result = await withTimeout(
      typeof task === 'function' ? task() : task,
      timeoutMs,
      `${source} algorithm timeout`
    )
    const payload = {
      status: 'success',
      source,
      cached: false,
      fallback: false,
      elapsedMs: Math.round(now() - startedAt),
      result
    }

    setCachedValue(cacheKey, payload)

    return payload
  } catch (error) {
    const fallbackResult = typeof fallback === 'function' ? await fallback(error) : fallback
    const payload = {
      status: 'fallback',
      source: 'local',
      cached: false,
      fallback: true,
      elapsedMs: Math.round(now() - startedAt),
      message: error?.message || String(error),
      result: fallbackResult
    }

    setCachedValue(cacheKey, payload)

    return payload
  }
}
