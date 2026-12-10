/**
 * Verifies that every claim in an answer envelope is grounded in evidence
 * from the current run's evidence index.
 *
 * Rules:
 * - fact: requires >= 1 evidence ref present in the evidence index
 * - inference: requires >= 1 evidence ref AND non-empty method/model metadata
 * - recommendation: sets advisory=true, no evidence required
 *
 * Returns { valid, invalidClaims, coverage, advisory }
 */
export function verifyAnswerEnvelope(envelope, evidenceIndex) {
  const claims = Array.isArray(envelope?.claims) ? envelope.claims : []
  const index = evidenceIndex instanceof Map ? evidenceIndex : new Map()
  let advisory = Boolean(envelope?.advisory)
  const invalidClaims = []
  let grounded = 0

  for (const claim of claims) {
    const kind = claim?.kind || 'fact'
    const refs = Array.isArray(claim?.evidenceRefs) ? claim.evidenceRefs : []
    const hasEvidence = refs.some((ref) => index.has(ref))

    if (kind === 'recommendation') {
      advisory = true
      grounded += 1
      continue
    }

    if (kind === 'inference') {
      const hasMethod = Boolean(claim?.method)
      const hasModel = Boolean(claim?.model)
      if (hasEvidence && hasMethod && hasModel) {
        grounded += 1
      } else {
        invalidClaims.push({
          id: claim?.id || null,
          text: claim?.text || '',
          kind,
          reason: !hasEvidence ? 'missing-evidence' : (!hasMethod || !hasModel ? 'missing-method-or-model' : 'invalid')
        })
      }
      continue
    }

    // fact (default)
    if (hasEvidence) {
      grounded += 1
    } else {
      invalidClaims.push({
        id: claim?.id || null,
        text: claim?.text || '',
        kind: 'fact',
        reason: refs.length === 0 ? 'no-evidence-refs' : 'evidence-not-in-run'
      })
    }
  }

  const coverage = claims.length === 0 ? 0 : grounded / claims.length
  const valid = invalidClaims.length === 0

  return { valid, invalidClaims, coverage, advisory }
}
