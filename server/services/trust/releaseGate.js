const PASS_THROUGH = new Set(['partial', 'failed', 'data-insufficient'])

function hasText(value) {
  return value != null && String(value).trim().length > 0
}

/**
 * 发布状态只由证据决定。claimedStatus 不能单独把记录升到
 * internally-validated 或 qualified。
 */
export function decideReleaseStatus(input = {}) {
  const claimedStatus = String(input.claimedStatus || 'research')
  if (claimedStatus === 'disabled') return 'disabled'
  if (input.degraded === true) return 'research'

  const threshold = Number(input.smallSampleThreshold)
  const sampleCount = Number(input.sampleCount)
  if (Number.isFinite(threshold) && Number.isFinite(sampleCount) && sampleCount < threshold) {
    return 'research'
  }

  const hasReport = hasText(input.validationReportId)
  if (hasReport && input.internallyValidated === true && input.externalReview === true) {
    return 'qualified'
  }
  if (hasReport && input.internallyValidated === true) return 'internally-validated'
  if (PASS_THROUGH.has(claimedStatus)) return claimedStatus
  return 'research'
}
