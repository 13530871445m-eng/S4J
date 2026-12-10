/**
 * 语义相似度桥接: 调用后端 /api/semantic/similarity
 * 后端使用 sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2 (Reimers & Gurevych, 2019)
 * 本地无可用 Python 环境时降级到归一化编辑距离。
 */
import { apiJson } from '../apiClient.js'
import { withTimeoutSignal } from '../requestControl.js'

const API_TIMEOUT_MS = 8000

function levenshteinSimilarity(a, b) {
  if (a === b) return 1
  if (!a || !b) return 0
  const m = a.length, n = b.length
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0))
  for (let i = 0; i <= m; i++) dp[i][0] = i
  for (let j = 0; j <= n; j++) dp[0][j] = j
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
    }
  }
  return 1 - dp[m][n] / Math.max(m, n)
}

export async function semanticSimilarity(rowsA = [], rowsB = []) {
  if (rowsA.length === 0 || rowsB.length === 0) return []
  const control = withTimeoutSignal(undefined, API_TIMEOUT_MS)
  try {
    const data = await apiJson('/semantic/similarity', {
      method: 'POST',
      body: JSON.stringify({ rowsA, rowsB }),
      signal: control.signal
    })
    if (Array.isArray(data?.matrix)) return data.matrix
  } catch (e) {
    // swallow and fall back
  } finally {
    control.dispose()
  }
  return rowsA.map((a) => rowsB.map((b) => Number(levenshteinSimilarity(String(a), String(b)).toFixed(4))))
}

export const semanticBridgeAvailable = () => typeof fetch === 'function'
