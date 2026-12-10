import { describe, expect, it } from 'vitest'
import { createSpecialGasCatalogRegistry } from '../domains/specialGas/catalogRegistry.js'

describe('special gas catalog registry', () => {
  it('keeps unverified sources in research and rejects dangling references', () => {
    const registry = createSpecialGasCatalogRegistry({
      sources: [{ id: 'nist-h2', title: 'NIST Chemistry WebBook: Hydrogen', level: 'A', verificationStatus: 'verified', verifiedAt: '2026-07-14', verifiedBy: 'reviewer-1', url: 'https://webbook.nist.gov/cgi/cbook.cgi?ID=C1333740&Mask=1' }],
      materials: [{ id: 'hydrogen-v1', name: '氢气', status: 'verified', references: ['nist-h2'], properties: {} }],
      equipment: [],
      barriers: []
    })
    expect(registry.resolveEvidenceReadiness(['nist-h2'])).toBe('verified')
    expect(() => registry.requireSources(['missing-source'])).toThrow('未登记来源')
  })

  it('returns immutable catalog snapshots and candidate readiness', () => {
    const registry = createSpecialGasCatalogRegistry({
      sources: [{ id: 'candidate', title: 'Candidate', verificationStatus: 'candidate', level: 'C', url: 'https://example.com' }],
      materials: [{ id: 'h2', name: '氢气', status: 'candidate', references: ['candidate'], properties: { molarMassKgMol: 0.002016 } }],
      equipment: [{ id: 'cabinet', name: '气柜', status: 'candidate', references: [], barrierIds: [] }],
      barriers: []
    })
    const materials = registry.listMaterials()
    expect(materials).toHaveLength(1)
    expect(registry.resolveEvidenceReadiness(['candidate'])).toBe('candidate')
    expect(() => { materials[0].name = 'changed' }).toThrow()
  })
})
