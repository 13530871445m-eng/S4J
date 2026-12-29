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
  queryTerms.forEach((term) => {
    const df = corpus.df.get(term) || 0
    if (df === 0) return
    const idf = Math.log(1 + (corpus.N - df + 0.5) / (df + 0.5))
    const tf = doc.tf.get(term) || 0
    const norm = 1 - b + b * (doc.length / Math.max(1, corpus.avgLen))
    score += idf * (tf * (k1 + 1)) / (tf + k1 * norm)
  })
  return score
}

function accidentToText(accident = {}) {
  return [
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
}

export function findSimilarByBm25({ accident, allAccidents = [], limit = 5 } = {}) {
  if (!accident) return []
  const corpus = buildCorpus([accidentToText(accident), ...allAccidents.map(accidentToText)])
  const [query, ...rest] = corpus.docs
  if (!query) return []
  const maxScore = Math.max(...rest.map((doc) => bm25Score(query.terms, doc, corpus)), 0.0001)
  return rest.map((doc, i) => {
    const score = bm25Score(query.terms, doc, corpus)
    return {
      accidentId: allAccidents[i]?.id,
      accidentName: allAccidents[i]?.['事故名称'] || '',
      accidentType: allAccidents[i]?.['事故类型'] || '',
      similarityScore: Number(Math.min(1, score / maxScore).toFixed(4)),
      bm25Raw: Number(score.toFixed(4))
    }
  })
    .sort((a, b) => b.similarityScore - a.similarityScore)
    .slice(0, limit)
}
