import { verifyAnswerEnvelope } from './citationVerifier.js'

/**
 * Computes a deterministic trust assessment from run artifacts.
 *
 * Inputs:
 * - claims: answer claims (fact / inference / recommendation)
 * - evidenceIndex: Map of current-run evidence refs
 * - toolResults: array of tool call results (with status)
 * - dataCompleteness: 0..1 ratio of expected fields present
 * - modelReleaseStatus: 'qualified' | 'research' | 'disabled'
 *
 * Output: { evidenceCoverage, dataCompleteness, toolReliability, modelReleaseStatus, level }
 *
 * Level thresholds (Spec 12.6):
 * - high:   evidenceCoverage == 1 AND dataCompleteness >= 0.8 AND toolReliability == 1 AND modelReleaseStatus == 'qualified'
 * - medium: evidenceCoverage >= 0.6 AND dataCompleteness >= 0.5 AND toolReliability >= 0.8 AND modelReleaseStatus != 'disabled'
 *           (research models are capped at medium)
 * - low:    anything else, including disabled models or failed tools
 *
 * Provider-supplied levels are ignored.
 */
export function computeTrustAssessment(input = {}) {
  const claims = Array.isArray(input.claims) ? input.claims : []
  const evidenceIndex = input.evidenceIndex instanceof Map ? input.evidenceIndex : new Map()
  const toolResults = Array.isArray(input.toolResults) ? input.toolResults : []
  const dataCompleteness = clampRatio(Number(input.dataCompleteness) || 0)
  const modelReleaseStatus = ['qualified', 'research', 'disabled'].includes(input.modelReleaseStatus)
    ? input.modelReleaseStatus
    : 'research'

  // Evidence coverage via the citation verifier (only fact/inference claims count)
  const factClaims = claims.filter((c) => c?.kind === 'fact' || c?.kind === 'inference')
  let evidenceCoverage = 1
  if (factClaims.length > 0) {
    const verification = verifyAnswerEnvelope({ claims: factClaims, advisory: false }, evidenceIndex)
    evidenceCoverage = verification.coverage
  }

  // Tool reliability
  const successfulTools = toolResults.filter((r) => r?.status === 'success').length
  const toolReliability = toolResults.length === 0 ? 1 : successfulTools / toolResults.length

  const level = computeLevel({
    evidenceCoverage,
    dataCompleteness,
    toolReliability,
    modelReleaseStatus
  })

  return {
    evidenceCoverage,
    dataCompleteness,
    toolReliability,
    modelReleaseStatus,
    level
  }
}

function clampRatio(value) {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

function computeLevel({ evidenceCoverage, dataCompleteness, toolReliability, modelReleaseStatus }) {
  // Disabled models always produce low trust
  if (modelReleaseStatus === 'disabled') return 'low'
  // Failed tools always produce low trust
  if (toolReliability < 1) return 'low'
  // Low data completeness produces low trust
  if (dataCompleteness < 0.5) return 'low'

  // High trust requires everything perfect AND qualified models
  if (
    evidenceCoverage === 1 &&
    dataCompleteness >= 0.8 &&
    toolReliability === 1 &&
    modelReleaseStatus === 'qualified'
  ) {
    return 'high'
  }

  // Research models are capped at medium
  if (modelReleaseStatus === 'research') return 'medium'

  // Medium threshold
  if (evidenceCoverage >= 0.6 && dataCompleteness >= 0.5 && toolReliability >= 0.8) {
    return 'medium'
  }

  return 'low'
}
