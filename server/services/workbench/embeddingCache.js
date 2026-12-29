import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

// v1.3 (A12): SBERT 语料 embeddings 缓存层。
// 设计：把"全部候选事故的 embeddings"只编码一次（按 dataset_signature 落盘），
// 之后每个事故的相似度检索只取自己与候选的 embedding 在 Node 内算余弦，
// 不再让 Python 反复编码整个语料。预热从 O(N^2) 降为一次 O(N) 编码。

function readEmbedManifest() {
  const modelDir = process.env.S4J_EMBED_MODEL_DIR
    || path.join(import.meta.dirname, '..', '..', 'models', 'bge-small-zh-v1.5-onnx')
  try {
    const manifest = JSON.parse(readFileSync(path.join(modelDir, 'model_manifest.json'), 'utf8'))
    const precision = String(process.env.S4J_EMBED_PRECISION || manifest.precisionDefault || 'fp32')
    const hash = String(manifest.sha256 || manifest.files?.[precision]?.sha256 || 'unresolved').slice(0, 8)
    return {
      modelId: manifest.modelId || 'bge-small-zh-v1.5',
      precision,
      hash,
      dim: Number(manifest.dim) || 512
    }
  } catch {
    return { modelId: 'bge-small-zh-v1.5', precision: String(process.env.S4J_EMBED_PRECISION || 'fp32'), hash: 'unresolved', dim: 512 }
  }
}

function embedSignatureParts() {
  const manifest = readEmbedManifest()
  return {
    modelKey: `${manifest.modelId}:${manifest.precision}:${manifest.hash}`,
    dim: manifest.dim
  }
}
const DEFAULT_EMBEDDING_CACHE_DIR = path.join(import.meta.dirname, '..', '..', 'data', 'python-cache')
let embeddingCacheDir = process.env.S4J_DATA_DIR
  ? path.join(path.resolve(process.env.S4J_DATA_DIR), 'python-cache')
  : DEFAULT_EMBEDDING_CACHE_DIR
let embeddingCacheMaxFiles = 64
let embeddingExpectedDim = null

const memoryCache = new Map() // signature -> Map<accidentId, Float32Array(normalized)>
const identityCache = new Map() // 同一批事故对象 -> 已建好的向量表，命中时不再重算内容签名
const building = new Map() // signature -> Promise<Map> （防止并发重复编码）
const objectTokens = new WeakMap()
let nextObjectToken = 1
let signatureBuilds = 0

function objectToken(value) {
  let token = objectTokens.get(value)
  if (!token) {
    token = nextObjectToken
    nextObjectToken += 1
    objectTokens.set(value, token)
  }
  return token
}

function identityKey(accidents, textOf, variant) {
  const tokens = accidents.map((accident) => objectToken(accident))
  tokens.sort((left, right) => left - right)
  return `${variant}\0${objectToken(textOf)}\0${tokens.join(',')}`
}

export function embeddingSignatureBuildCount() {
  return signatureBuilds
}

export function resetEmbeddingCacheForTests() {
  signatureBuilds = 0
  memoryCache.clear()
  identityCache.clear()
  building.clear()
}

export function accidentText(accident = {}) {
  return [
    accident.事故名称,
    accident.事故类型,
    accident.工艺设备,
    accident.工艺操作,
    accident.运营阶段,
    accident.化工工艺,
    accident.直接原因,
    accident.间接原因
  ]
    .map((v) => String(v ?? '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ')
}

function sha1(text) {
  return createHash('sha1').update(text).digest('hex')
}

export function configureEmbeddingCache({ cacheDir, maxFiles, expectedDim } = {}) {
  if (cacheDir) embeddingCacheDir = path.resolve(cacheDir)
  if (Number.isFinite(Number(maxFiles)) && Number(maxFiles) > 0) embeddingCacheMaxFiles = Number(maxFiles)
  if (expectedDim === null) embeddingExpectedDim = null
  else if (Number.isFinite(Number(expectedDim)) && Number(expectedDim) > 0) embeddingExpectedDim = Number(expectedDim)
  return { cacheDir: embeddingCacheDir, maxFiles: embeddingCacheMaxFiles, expectedDim: embeddingExpectedDim }
}

function ensureDir() {
  if (!existsSync(embeddingCacheDir)) {
    mkdirSync(embeddingCacheDir, { recursive: true })
  }
}

function filePathFor(signature) {
  return path.join(embeddingCacheDir, `emb_${sha1(signature)}.json`)
}

function gcEmbeddingCache() {
  if (!existsSync(embeddingCacheDir)) return
  const files = readdirSync(embeddingCacheDir)
    .filter((name) => /^emb_[a-f0-9]+\.json$/.test(name))
    .map((name) => {
      const filePath = path.join(embeddingCacheDir, name)
      return { filePath, mtime: statSync(filePath).mtimeMs }
    })
    .sort((left, right) => right.mtime - left.mtime)
  for (const extra of files.slice(embeddingCacheMaxFiles)) {
    try { unlinkSync(extra.filePath) } catch { /* ignore stale cache deletion races */ }
  }
}

// 跨查询稳定：基于"全量事故 id + 文本"的排序哈希，与具体哪个事故作为查询无关。
// variant 区分不同文本提取函数（如 accimap 的 accidentText 与 reverse 的 buildSemanticQuery），
// 各自独立缓存，互不干扰。
function buildSignature(accidents, textOf, variant) {
  signatureBuilds += 1
  const rows = accidents
    .map((a) => [String(a?.id ?? ''), textOf(a)])
    .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
  return `emb:${variant}:${embedSignatureParts().modelKey}:${accidents.length}:${sha1(JSON.stringify(rows))}`
}

function normalize(vec) {
  let n = 0
  for (let i = 0; i < vec.length; i++) n += vec[i] * vec[i]
  n = Math.sqrt(n) || 1
  const out = new Float32Array(vec.length)
  for (let i = 0; i < vec.length; i++) out[i] = vec[i] / n
  return out
}

function dot(a, b) {
  let s = 0
  const len = Math.min(a.length, b.length)
  for (let i = 0; i < len; i++) s += a[i] * b[i]
  return s
}

function saveToDisk(signature, accidents, map) {
  ensureDir()
  const ids = []
  const vectors = []
  for (const a of accidents) {
    const id = String(a?.id ?? '')
    const v = map.get(id)
    if (v) {
      ids.push(id)
      vectors.push(Array.from(v))
    }
  }
  writeFileSync(filePathFor(signature), JSON.stringify({ signature, model: embedSignatureParts().modelKey, ids, vectors }))
  gcEmbeddingCache()
}

function loadFromDisk(signature) {
  try {
    const data = JSON.parse(readFileSync(filePathFor(signature), 'utf8'))
    if (!data || data.model !== embedSignatureParts().modelKey || !Array.isArray(data.ids) || !Array.isArray(data.vectors)) {
      return null
    }
    const map = new Map()
    data.ids.forEach((id, i) => {
      const vector = data.vectors[i]
      if (!Array.isArray(vector) || vector.length === 384) return
      if (embeddingExpectedDim && vector.length !== embeddingExpectedDim) return
      map.set(id, Float32Array.from(vector))
    })
    return map
  } catch {
    return null
  }
}

export async function ensureAccidentEmbeddings(fullAccidents, runPythonService, { textOf = accidentText, variant = 'accimap' } = {}) {
  const accidents = Array.isArray(fullAccidents) ? fullAccidents : []
  const ident = identityKey(accidents, textOf, variant)
  const known = identityCache.get(ident)
  if (known) return known

  const signature = buildSignature(accidents, textOf, variant)
  const cached = memoryCache.get(signature)
  if (cached) {
    identityCache.set(ident, cached)
    return cached
  }
  if (building.has(signature)) return building.get(signature)

  const p = (async () => {
    let map = loadFromDisk(signature)
    if (!map) {
      const texts = accidents.map(textOf)
      const result = await runPythonService('similarity_service.py', { mode: 'encode', texts })
      const embeddings = result?.embeddings
      if (!Array.isArray(embeddings) || embeddings.length !== accidents.length) {
        throw new Error('SBERT encode returned an unexpected shape')
      }
      map = new Map()
      accidents.forEach((a, i) => {
        const vector = embeddings[i]
        if (!Array.isArray(vector) || vector.length === 384) {
          throw new Error(`SBERT encode dimension ${vector?.length ?? 'unknown'} is incompatible with the current embedding model`)
        }
        if (embeddingExpectedDim && vector.length !== embeddingExpectedDim) {
          throw new Error(`SBERT encode dimension ${vector?.length ?? 'unknown'} does not match expected ${embeddingExpectedDim}`)
        }
        map.set(String(a?.id ?? ''), normalize(vector))
      })
      saveToDisk(signature, accidents, map)
    }
    memoryCache.set(signature, map)
    identityCache.set(ident, map)
    return map
  })()

  building.set(signature, p)
  try {
    return await p
  } finally {
    building.delete(signature)
  }
}

// 返回与 candidates 顺序一致的余弦相似度数组（[-1,1]，向量已归一化故即点积）。
export async function computeSemanticSimilarities(queryAccident, candidates, { runPythonService } = {}) {
  if (typeof runPythonService !== 'function') return null
  // candidates 通常已是"全量事故 - 查询"，拼回查询即可得到完整数据集，
  // 使缓存签名在所有查询间保持一致（全量只需编码一次）。
  const fullAccidents = candidates.concat([queryAccident])
  const map = await ensureAccidentEmbeddings(fullAccidents, runPythonService)
  const queryId = String(queryAccident?.id ?? '')
  const q = map.get(queryId)
  if (!q) throw new Error('query embedding missing from corpus cache')
  return candidates.map((c) => {
    const v = map.get(String(c?.id ?? ''))
    return v ? dot(q, v) : 0
  })
}

// 通用入口：用一段查询文本对一批候选事故算余弦相似度，复用 corpus embeddings 缓存。
// 适用于"查询不是事故对象"的场景（如 reverseTraceService 的事故描述文本）。
// candidateAccidents 只需是候选子集（如关键词粗筛后的 ≤100 条），但 fullAccidents 应传全量，
// 以保证 corpus 缓存签名在全量数据集上稳定、跨调用复用。
export async function scoreQueryAgainstAccidents(
  queryText,
  candidateAccidents,
  { runPythonService, textOf = accidentText, variant = 'accimap', fullAccidents } = {}
) {
  if (typeof runPythonService !== 'function') return null
  const corpus = await ensureAccidentEmbeddings(fullAccidents || candidateAccidents, runPythonService, { textOf, variant })
  const encoded = await runPythonService('similarity_service.py', { mode: 'encode', texts: [queryText] })
  const embeddings = encoded?.embeddings
  if (!Array.isArray(embeddings) || embeddings.length < 1) {
    throw new Error('SBERT encode returned no query embedding')
  }
  const q = normalize(embeddings[0])
  return candidateAccidents.map((a) => {
    const v = corpus.get(String(a?.id ?? ''))
    return v ? dot(q, v) : 0
  })
}
