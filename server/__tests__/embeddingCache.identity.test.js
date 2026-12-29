import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('node:fs', () => ({
  existsSync: () => true,
  mkdirSync: () => {},
  readdirSync: () => [],
  statSync: () => ({ mtimeMs: 0 }),
  unlinkSync: () => {},
  readFileSync: () => {
    throw new Error('cache miss')
  },
  writeFileSync: () => {}
}))

const {
  computeSemanticSimilarities,
  embeddingSignatureBuildCount,
  resetEmbeddingCacheForTests
} = await import('../services/workbench/embeddingCache.js')

function createCorpus() {
  return [
    { id: '1', 事故名称: '甲储罐爆炸', 事故类型: '爆炸', 直接原因: '安全阀失效' },
    { id: '2', 事故名称: '乙管道泄漏', 事故类型: '泄漏', 直接原因: '法兰松动' },
    { id: '3', 事故名称: '丙反应釜爆炸', 事故类型: '爆炸', 直接原因: '超温' }
  ]
}

function encode(_script, payload) {
  return {
    embeddings: payload.texts.map((_, index) => [1, index + 1, 0.25])
  }
}

describe('embedding corpus identity cache', () => {
  beforeEach(() => {
    resetEmbeddingCacheForTests()
  })

  it('does not rebuild the corpus signature for the same accident objects', async () => {
    const corpus = createCorpus()
    const runPythonService = vi.fn(encode)
    const query = corpus[0]
    const candidates = corpus.filter((item) => item !== query)

    const first = await computeSemanticSimilarities(query, candidates, { runPythonService })
    const buildsAfterFirst = embeddingSignatureBuildCount()
    const second = await computeSemanticSimilarities(query, candidates, { runPythonService })

    expect(second).toEqual(first)
    expect(buildsAfterFirst).toBe(1)
    expect(embeddingSignatureBuildCount()).toBe(buildsAfterFirst)
    expect(runPythonService).toHaveBeenCalledTimes(1)

    const otherQuery = corpus[1]
    const otherCandidates = corpus.filter((item) => item !== otherQuery)
    await computeSemanticSimilarities(otherQuery, otherCandidates, { runPythonService })
    expect(embeddingSignatureBuildCount()).toBe(buildsAfterFirst)
    expect(runPythonService).toHaveBeenCalledTimes(1)
  })

  it('rebuilds the signature when the corpus objects change', async () => {
    const corpus = createCorpus()
    const runPythonService = vi.fn(encode)
    await computeSemanticSimilarities(corpus[0], corpus.slice(1), { runPythonService })

    const revised = corpus.map((item) => ({ ...item }))
    revised[0] = { ...revised[0], 事故名称: '甲储罐修订' }
    await computeSemanticSimilarities(revised[0], revised.slice(1), { runPythonService })

    expect(embeddingSignatureBuildCount()).toBe(2)
    expect(runPythonService).toHaveBeenCalledTimes(2)
  })
})
