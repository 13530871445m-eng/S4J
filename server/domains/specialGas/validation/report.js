export function buildSpecialGasValidationReport(result, { projectId, runId, snapshotHash, frozenSnapshotHash = snapshotHash, handbookHash, manifestHash, modelVersion = 'special-gas-v1' } = {}) {
  const payload = { reportType: 'internal-validation', validationStatus: result.validationStatus, projectId, runId, snapshotHash: frozenSnapshotHash, frozenSnapshotHash, handbookHash, manifestHash, modelVersion, metrics: result.metrics, bootstrapIntervals: result.bootstrapIntervals, caseMetrics: result.caseMetrics, failures: result.failures, resultHash: result.resultHash }
  return { ...payload, reportJson: JSON.stringify(payload) }
}
