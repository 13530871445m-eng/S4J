/**
 * BM25 文本相似度 - 化工事故报告检索
 * 标准: Robertson & Zaragoza (2009) "The Probabilistic Relevance Framework: BM25 and Beyond"
 */
import { normalizeText } from '../../utils/dataFormat.js'
import { tokenizeChemicalDomain } from './chemicalDomainLexicon.js'

const TOKEN_PATTERN = /[\u4e00-\u9fa5]|[A-Za-z][A-Za-z0-9_-]+|\d+(?:\.\d+)?/g

function tokenize(text = '', { domain = true } = {}) {
  const cleaned = normalizeText(text)
  if (!cleaned) return []
  if (domain) return tokenizeChemicalDomain(cleaned)
  return cleaned.match(TOKEN_PATTERN) || []
}

function buildCorpus(documents) {
  const docs = documents.map((doc) => tokenize(doc))
  const df = new Map()
  const tfDocs = docs.map((terms) => {
    const tf = new Map()
    terms.forEach((t) => tf.set(t, (tf.get(t) || 0) + 1))
    terms.forEach((t) => { if (!df.has(t)) df.set(t, 0); df.set(t, df.get(t) + 1) })
    return { terms, tf, length: terms.length }
  })
  const avgLen = tfDocs.reduce((sum, d) => sum + d.length, 0) / Math.max(1, tfDocs.length)
  return { docs: tfDocs, df, avgLen, N: tfDocs.length }
}

function bm25Score(queryTerms, doc, corpus, k1 = 1.5, b = 0.75) {
  let score = 0
  const norm = 1 - b + b * (doc.length / Math.max(1, corpus.avgLen))
  for (let index = 0; index < queryTerms.length; index += 1) {
    const term = queryTerms[index]
    const df = corpus.df.get(term) || 0
    if (df === 0) continue
    const idf = Math.log(1 + (corpus.N - df + 0.5) / (df + 0.5))
    const tf = doc.tf.get(term) || 0
    score += idf * (tf * (k1 + 1)) / (tf + k1 * norm)
  }
  return score
}

const textCache = new WeakMap()

function accidentToText(accident = {}) {
  if (accident && typeof accident === 'object' && textCache.has(accident)) return textCache.get(accident)
  const text = [
    accident['事故名称'],
    accident['事故类型'],
    accident['直接原因'],
    accident['间接原因'],
    accident['工艺设备'],
    accident['工艺操作'],
    accident['运营阶段'],
    accident['化工工艺'],
    accident['行业'],
    accident['省份'],
    accident['事故等级']
  ].filter(Boolean).join(' ')
  if (accident && typeof accident === 'object') textCache.set(accident, text)
  return text
}

const tokenCache = new Map()
let corpusCache = { key: '', corpus: null, accidents: [] }

function tokensForAccident(accident = {}) {
  const text = accidentToText(accident)
  const key = `${accident?.id ?? ''}::${text}`
  const cached = tokenCache.get(key)
  if (cached) return cached
  const tokens = tokenize(text)
  tokenCache.set(key, tokens)
  if (tokenCache.size > 4000) tokenCache.clear()
  return tokens
}

function buildCorpusFromTokens(tokenLists) {
  const df = new Map()
  const tfDocs = tokenLists.map((terms) => {
    const tf = new Map()
    terms.forEach((t) => tf.set(t, (tf.get(t) || 0) + 1))
    terms.forEach((t) => { if (!df.has(t)) df.set(t, 0); df.set(t, df.get(t) + 1) })
    return { terms, tf, length: terms.length }
  })
  const avgLen = tfDocs.reduce((sum, d) => sum + d.length, 0) / Math.max(1, tfDocs.length)
  return { docs: tfDocs, df, avgLen, N: tfDocs.length }
}

function universeAccidents(accident, allAccidents) {
  const seen = new Set()
  const universe = []
  for (const item of [accident, ...allAccidents]) {
    const key = `${item?.id ?? ''}::${accidentToText(item)}`
    if (seen.has(key)) continue
    seen.add(key)
    universe.push(item)
  }
  return universe.sort((left, right) => String(left?.id ?? '').localeCompare(String(right?.id ?? ''), 'zh-Hans-CN'))
}

function corpusFor(accident, allAccidents) {
  const universe = universeAccidents(accident, allAccidents)
  const key = universe.map((item) => `${item?.id ?? ''}:${accidentToText(item).length}`).join('|')
  if (corpusCache.key === key && corpusCache.corpus) return corpusCache
  const corpus = buildCorpusFromTokens(universe.map(tokensForAccident))
  corpusCache = { key, corpus, accidents: universe }
  return corpusCache
}

export function findSimilarByBm25({ accident, allAccidents = [], limit = 5 } = {}) {
  if (!accident) return []
  const cached = corpusFor(accident, allAccidents)
  const queryTerms = tokensForAccident(accident)
  const scored = []
  for (let index = 0; index < cached.accidents.length; index += 1) {
    const candidate = cached.accidents[index]
    if (String(candidate?.id ?? '') === String(accident?.id ?? '') && accidentToText(candidate) === accidentToText(accident)) continue
    scored.push({
      accidentId: candidate?.id,
      accidentName: candidate?.['事故名称'] || '',
      accidentType: candidate?.['事故类型'] || '',
      bm25Raw: bm25Score(queryTerms, cached.corpus.docs[index], cached.corpus)
    })
  }
  const maxScore = Math.max(...scored.map((item) => item.bm25Raw), 0.0001)
  return scored
    .map((item) => ({
      ...item,
      similarityScore: Number(Math.min(1, item.bm25Raw / maxScore).toFixed(4)),
      bm25Raw: Number(item.bm25Raw.toFixed(4))
    }))
    .sort((a, b) => b.similarityScore - a.similarityScore)
    .slice(0, limit)
}
