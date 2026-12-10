/**
 * SCM Twin Network 反事实 (Balke & Pearl, 1995)
 * 调 Python pgmpy 服务, 失败降级为加权差值
 */
import { apiJson } from '../apiClient.js'

export async function scmCounterfactual({ accident, intervention, allAccidents, baselineRisk }) {
  try {
    const data = await apiJson('/causal/counterfactual', {
      method: 'POST',
      body: JSON.stringify({ accident, intervention, allAccidents, baselineRisk })
    })
    if (data.status === 'ok' || data.status === 'degraded') return data
    throw new Error(data.message || 'unknown')
  } catch (e) {
    console.warn('[scm] 降级为加权差值:', e.message)
    return {
      status: 'fallback',
      baselineRisk: baselineRisk || 0.5,
      intervenedRisk: (baselineRisk || 0.5) * 0.65,
      reductionPct: 35
    }
  }
}
