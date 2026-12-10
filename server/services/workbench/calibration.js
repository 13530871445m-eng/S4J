const DEFAULT_THRESHOLDS = {
  minimumCases: 50,
  riskAgreement: 0.9,
  topFactorOverlap: 0.8,
  evidenceCompleteness: 0.95
}

function normalized(value) {
  return String(value ?? '').trim().toLowerCase()
}

function topOverlap(reference, fallback) {
  const expected = [...new Set((reference || []).slice(0, 3).map(normalized).filter(Boolean))]
  const actual = new Set((fallback || []).slice(0, 3).map(normalized).filter(Boolean))
  if (expected.length === 0) return 1
  return expected.filter((item) => actual.has(item)).length / expected.length
}

function round(value) {
  return Number((Number.isFinite(Number(value)) ? Number(value) : 0).toFixed(4))
}

function evidenceCompleteness(fallback = {}) {
  const identityPresent = Boolean(normalized(
    fallback.accidentId ?? fallback.id ?? fallback.accident?.id ?? fallback.accidentName
  ))
  const evidence = Array.isArray(fallback.evidence)
    ? fallback.evidence
    : Array.isArray(fallback.analysis?.evidence) ? fallback.analysis.evidence : []
  const evidencePresent = evidence.length > 0
  const sourceFieldPresent = evidence.some((item) => Boolean(normalized(item?.sourceField)))
  const traceNodes = Array.isArray(fallback.traceNodes)
    ? fallback.traceNodes
    : Array.isArray(fallback.trace?.graph?.nodes) ? fallback.trace.graph.nodes : []
  const traceNodePresent = traceNodes.length > 0
  return [identityPresent, evidencePresent, sourceFieldPresent, traceNodePresent]
    .filter(Boolean).length / 4
}

function failureDetail(metric, value, threshold, comparator) {
  return { metric, value: round(value), threshold: round(threshold), comparator }
}

export function evaluateWorkbenchCalibration(cases = [], thresholds = {}) {
  const rules = { ...DEFAULT_THRESHOLDS, ...thresholds }
  const validCases = (Array.isArray(cases) ? cases : []).filter((item) => item?.reference && item?.fallback)
  const count = validCases.length
  const riskAgreement = count === 0 ? 0 : validCases.filter((item) => normalized(item.reference.riskLevel) === normalized(item.fallback.riskLevel)).length / count
  const topFactorOverlap = count === 0 ? 0 : validCases.reduce((sum, item) => sum + topOverlap(item.reference.topFactors, item.fallback.topFactors), 0) / count
  const completeness = count === 0 ? 0 : validCases.reduce((sum, item) => sum + evidenceCompleteness(item.fallback), 0) / count
  const failures = []
  const failureDetails = []
  if (!Number.isFinite(count) || count < rules.minimumCases) {
    failures.push('minimumCases')
    failureDetails.push(failureDetail('minimumCases', count, rules.minimumCases, '>='))
  }
  if (!Number.isFinite(riskAgreement) || riskAgreement < rules.riskAgreement) {
    failures.push('riskAgreement')
    failureDetails.push(failureDetail('riskAgreement', riskAgreement, rules.riskAgreement, '>='))
  }
  if (!Number.isFinite(topFactorOverlap) || topFactorOverlap < rules.topFactorOverlap) {
    failures.push('topFactorOverlap')
    failureDetails.push(failureDetail('topFactorOverlap', topFactorOverlap, rules.topFactorOverlap, '>='))
  }
  if (!Number.isFinite(completeness) || completeness < rules.evidenceCompleteness) {
    failures.push('evidenceCompleteness')
    failureDetails.push(failureDetail('evidenceCompleteness', completeness, rules.evidenceCompleteness, '>='))
  }

  return {
    qualified: failures.length === 0,
    status: failures.length === 0 ? 'qualified' : 'unqualified',
    caseCount: count,
    riskAgreement: round(riskAgreement),
    topFactorOverlap: round(topFactorOverlap),
    evidenceCompleteness: round(completeness),
    thresholds: rules,
    failures,
    failureDetails
  }
}

export { DEFAULT_THRESHOLDS, evidenceCompleteness }
