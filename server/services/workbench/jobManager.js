export function createJobManager({ concurrency = 1, maxCompleted = 500, ttlMs = 30 * 60 * 1000, now = () => Date.now() } = {}) {
  const maxConcurrency = Math.max(1, Number(concurrency) || 1)
  const completedLimit = Math.max(1, Number(maxCompleted) || 500)
  const completedTtlMs = Math.max(1, Number(ttlMs) || 30 * 60 * 1000)
  const active = new Map()
  const queued = new Map()
  const completed = new Map()
  const queue = []
  let sequence = 0

  function statusFor(entry, status) {
    return {
      key: entry.key,
      status,
      priority: entry.priority,
      createdAt: entry.createdAt,
      startedAt: entry.startedAt || null,
      finishedAt: entry.finishedAt || null,
      error: entry.error || null
    }
  }

  function pruneCompleted() {
    const cutoff = now() - completedTtlMs
    for (const [key, entry] of completed) {
      const finished = Date.parse(entry.finishedAt || '') || 0
      if (finished && finished < cutoff) completed.delete(key)
    }
    while (completed.size > completedLimit) {
      const oldest = completed.keys().next().value
      completed.delete(oldest)
    }
  }

  function pump() {
    while (active.size < maxConcurrency && queue.length > 0) {
      const entry = queue.shift()
      queued.delete(entry.key)
      entry.startedAt = new Date().toISOString()
      active.set(entry.key, entry)

      Promise.resolve()
        .then(() => entry.task())
        .then((result) => {
          entry.result = result
          entry.resolve(result)
        }, (error) => {
          entry.error = error instanceof Error ? error.message : String(error)
          entry.reject(error)
        })
        .finally(() => {
          active.delete(entry.key)
          entry.finishedAt = new Date().toISOString()
          completed.set(entry.key, entry)
          pruneCompleted()
          pump()
        })
    }
  }

  function run(key, task, { priority = 0 } = {}) {
    const normalizedKey = String(key)
    pruneCompleted()
    if (active.has(normalizedKey)) return active.get(normalizedKey).promise
    if (queued.has(normalizedKey)) return queued.get(normalizedKey).promise

    let resolve
    let reject
    const promise = new Promise((resolvePromise, rejectPromise) => {
      resolve = resolvePromise
      reject = rejectPromise
    })
    const entry = {
      key: normalizedKey,
      task,
      priority: Number(priority) || 0,
      sequence: sequence++,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      error: null,
      promise,
      resolve,
      reject
    }
    completed.delete(normalizedKey)
    queued.set(normalizedKey, entry)
    queue.push(entry)
    queue.sort((left, right) => right.priority - left.priority || left.sequence - right.sequence)
    pump()
    return promise
  }

  function getStatus(key) {
    pruneCompleted()
    const normalizedKey = String(key)
    if (active.has(normalizedKey)) return statusFor(active.get(normalizedKey), 'running')
    if (queued.has(normalizedKey)) return statusFor(queued.get(normalizedKey), 'pending')
    if (completed.has(normalizedKey)) {
      const entry = completed.get(normalizedKey)
      return statusFor(entry, entry.error ? 'failed' : 'ready')
    }
    return null
  }

  return {
    run,
    getStatus,
    pruneCompleted,
    get activeCount() { return active.size },
    get pendingCount() { return queue.length },
    get completedCount() { return completed.size }
  }
}
