/**
 * pgmpy 桥接层 - 通过后端 /api/bn/* 调用真实贝叶斯网络
 * 标准: Ankan & Panda (2015) pgmpy: Probabilistic Graphical Models using Python
 * 本地无后端时使用本地启发式降级,绝不抛出异常。
 */
import { apiJson } from '../apiClient.js'
import { withTimeoutSignal } from '../requestControl.js'

const API_TIMEOUT_MS = 6000

async function postJson(path, payload) {
  const control = withTimeoutSignal(undefined, API_TIMEOUT_MS)
  try {
    return await apiJson(path, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
      signal: control.signal
    })
  } catch (e) {
    return null
  } finally {
    control.dispose()
  }
}

function localFallbackInference({ accident = {}, allAccidents = [], sensorEvidence = {} } = {}) {
  const evidenceCount = Array.isArray(sensorEvidence?.causeNums) ? sensorEvidence.causeNums.length : 0
  const baseProb = Math.min(0.65, 0.25 + (allAccidents.length || 0) * 0.01 + evidenceCount * 0.04)
  return {
    source: 'pgmpy-local-fallback',
    accidentProbability: Number(baseProb.toFixed(4)),
    nodePosteriors: [],
    levelPosteriors: [],
    dominantPaths: [],
    generatedAt: new Date().toISOString()
  }
}

export async function computeBnInference({ accident, allAccidents, sensorEvidence } = {}) {
  const response = await postJson('/api/bn/inference', { accident, allAccidents, sensorEvidence })
  if (response && response.status !== 'error' && response.status !== 'fallback' && response.accidentProbability != null) {
    return { ...response, source: response.source || 'pgmpy' }
  }
  return localFallbackInference({ accident, allAccidents, sensorEvidence })
}

export async function computeBnIntervention({ accident, allAccidents, interventions, sensorEvidence } = {}) {
  const response = await postJson('/api/bn/intervention', { accident, allAccidents, interventions, sensorEvidence })
  if (response && response.status !== 'error' && response.status !== 'fallback' && response.intervenedRisk != null) {
    return { ...response, source: response.source || 'pgmpy' }
  }
  const baseline = localFallbackInference({ accident, allAccidents, sensorEvidence })
  const reduction = Math.min(0.6, (interventions?.length || 0) * 0.12)
  return {
    source: 'pgmpy-local-fallback',
    baselineRisk: baseline.accidentProbability,
    intervenedRisk: Number((baseline.accidentProbability * (1 - reduction)).toFixed(4)),
    riskReduction: Number((baseline.accidentProbability * reduction).toFixed(4)),
    nodeChanges: [],
    generatedAt: new Date().toISOString()
  }
}

export async function findMpePath({ accident, allAccidents } = {}) {
  const response = await postJson('/api/bn/mpe', { accident, allAccidents })
  if (response && response.status !== 'error' && response.status !== 'fallback' && Array.isArray(response.path)) return response
  return { path: [], source: 'pgmpy-local-fallback' }
}
