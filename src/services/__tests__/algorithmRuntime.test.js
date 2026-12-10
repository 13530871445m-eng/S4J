import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { runAlgorithmTask, clearCache, clearAlgorithmRuntimeCache } from '../algorithmRuntime.js'

describe('algorithmRuntime 缓存 TTL 机制', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    clearCache()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('缓存命中返回先前计算的值并标记 cached: true', async () => {
    const task = vi.fn().mockResolvedValue({ score: 42 })
    const first = await runAlgorithmTask({
      cacheKey: 'algo:hit',
      task,
      source: 'backend'
    })
    expect(first.cached).toBe(false)
    expect(first.result).toEqual({ score: 42 })
    expect(task).toHaveBeenCalledTimes(1)

    const second = await runAlgorithmTask({
      cacheKey: 'algo:hit',
      task,
      source: 'backend'
    })
    expect(second.cached).toBe(true)
    expect(second.elapsedMs).toBe(0)
    expect(second.result).toEqual({ score: 42 })
    // task 不应被再次调用
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('缓存过期后返回 null 并重新计算', async () => {
    const task = vi.fn().mockResolvedValue({ score: 7 })
    const first = await runAlgorithmTask({
      cacheKey: 'algo:ttl',
      task,
      timeoutMs: 1000
    })
    expect(first.cached).toBe(false)
    expect(task).toHaveBeenCalledTimes(1)

    // 默认 TTL 为 5 分钟，前进 5 分 1 秒使缓存过期
    vi.advanceTimersByTime(5 * 60 * 1000 + 1000)

    const second = await runAlgorithmTask({
      cacheKey: 'algo:ttl',
      task,
      timeoutMs: 1000
    })
    expect(second.cached).toBe(false)
    expect(second.result).toEqual({ score: 7 })
    // 缓存过期后应重新调用 task
    expect(task).toHaveBeenCalledTimes(2)
  })

  it('缓存未过期时不会重新计算', async () => {
    const task = vi.fn().mockResolvedValue('payload')
    await runAlgorithmTask({ cacheKey: 'algo:fresh', task })

    // 前进 4 分钟（TTL 5 分钟内）
    vi.advanceTimersByTime(4 * 60 * 1000)

    const hit = await runAlgorithmTask({ cacheKey: 'algo:fresh', task })
    expect(hit.cached).toBe(true)
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('clearCache() 清空所有缓存', async () => {
    const task = vi.fn().mockResolvedValue('value')
    await runAlgorithmTask({ cacheKey: 'algo:clear', task })
    expect(task).toHaveBeenCalledTimes(1)

    clearCache()

    const after = await runAlgorithmTask({ cacheKey: 'algo:clear', task })
    expect(after.cached).toBe(false)
    expect(task).toHaveBeenCalledTimes(2)
  })

  it('clearAlgorithmRuntimeCache 与 clearCache 行为一致', async () => {
    const task = vi.fn().mockResolvedValue('value')
    await runAlgorithmTask({ cacheKey: 'algo:alias', task })
    expect(task).toHaveBeenCalledTimes(1)

    clearAlgorithmRuntimeCache()

    const after = await runAlgorithmTask({ cacheKey: 'algo:alias', task })
    expect(after.cached).toBe(false)
    expect(task).toHaveBeenCalledTimes(2)
  })

  it('不同 cacheKey 独立缓存', async () => {
    const taskA = vi.fn().mockResolvedValue('A')
    const taskB = vi.fn().mockResolvedValue('B')

    await runAlgorithmTask({ cacheKey: 'algo:key-a', task: taskA })
    await runAlgorithmTask({ cacheKey: 'algo:key-b', task: taskB })

    const hitA = await runAlgorithmTask({ cacheKey: 'algo:key-a', task: taskA })
    const hitB = await runAlgorithmTask({ cacheKey: 'algo:key-b', task: taskB })

    expect(hitA.cached).toBe(true)
    expect(hitA.result).toBe('A')
    expect(hitB.cached).toBe(true)
    expect(hitB.result).toBe('B')
    expect(taskA).toHaveBeenCalledTimes(1)
    expect(taskB).toHaveBeenCalledTimes(1)
  })

  it('空 cacheKey 不缓存，每次都重新执行', async () => {
    const task = vi.fn().mockResolvedValue('value')
    await runAlgorithmTask({ cacheKey: '', task })
    await runAlgorithmTask({ cacheKey: '', task })
    expect(task).toHaveBeenCalledTimes(2)
  })
})
