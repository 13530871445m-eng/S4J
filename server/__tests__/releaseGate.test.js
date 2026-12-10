import { describe, expect, it } from 'vitest'
import { decideReleaseStatus } from '../services/trust/releaseGate.js'

const reviewed = {
  validationReportId: 'report-1',
  internallyValidated: true,
  externalReview: true,
  sampleCount: 240,
  smallSampleThreshold: 200
}

describe('decideReleaseStatus', () => {
  it('keeps a claimed qualified status at research when no validation evidence exists', () => {
    expect(decideReleaseStatus({ claimedStatus: 'qualified' })).toBe('research')
    expect(decideReleaseStatus({
      claimedStatus: 'qualified',
      validationReportId: 'report-1'
    })).toBe('research')
  })

  it('returns internally-validated only with an internal report and no degradation', () => {
    expect(decideReleaseStatus({
      claimedStatus: 'research',
      validationReportId: 'report-1',
      internallyValidated: true,
      sampleCount: 240,
      smallSampleThreshold: 200
    })).toBe('internally-validated')
  })

  it('returns qualified only when internal validation has an independent external review', () => {
    expect(decideReleaseStatus(reviewed)).toBe('qualified')
    expect(decideReleaseStatus({ ...reviewed, externalReview: false })).toBe('internally-validated')
    expect(decideReleaseStatus({
      ...reviewed,
      internallyValidated: false
    })).toBe('research')
  })

  it('forces research for a small sample, a degraded source, or a missing report', () => {
    expect(decideReleaseStatus({ ...reviewed, sampleCount: 12 })).toBe('research')
    expect(decideReleaseStatus({ ...reviewed, degraded: true })).toBe('research')
    expect(decideReleaseStatus({ ...reviewed, validationReportId: '' })).toBe('research')
  })

  it('does not promote disabled, partial, or failed records', () => {
    expect(decideReleaseStatus({ ...reviewed, claimedStatus: 'disabled' })).toBe('disabled')
    expect(decideReleaseStatus({ claimedStatus: 'partial' })).toBe('partial')
    expect(decideReleaseStatus({ claimedStatus: 'failed' })).toBe('failed')
    expect(decideReleaseStatus({ claimedStatus: 'data-insufficient' })).toBe('data-insufficient')
  })
})
