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
      sources: [{ id: 'candidate', title: 'Candidate', verificationStatus: 'candidate', level: 'C', url: 'https://std.samr.gov.cn/' }],
      materials: [{ id: 'h2', name: '氢气', status: 'candidate', references: ['candidate'], properties: { molarMassKgMol: 0.002016 } }],
      equipment: [{ id: 'cabinet', name: '气柜', status: 'candidate', references: [], barrierIds: [] }],
      barriers: []
    })
    const materials = registry.listMaterials()
    expect(materials).toHaveLength(1)
    expect(registry.resolveEvidenceReadiness(['candidate'])).toBe('candidate')
    expect(() => { materials[0].name = 'changed' }).toThrow()
  })

  it('ships default catalogs with zero example.com, candidate-marked thresholds, no fabricated silane IDLH, and full gas-cabinet components/HAZOP rules', () => {
    const registry = createSpecialGasCatalogRegistry()
    const sources = registry.listSources()
    const sourceIds = new Set(sources.map((s) => s.id))

    expect(sources.some((s) => String(s.url || '').includes('example.com'))).toBe(false)
    expect(sources.every((s) => s.verificationStatus === 'candidate')).toBe(true)

    for (const materialId of ['silane-v1', 'hydrogen-v1', 'chlorine-v1']) {
      const material = registry.requireMaterial(materialId)
      const refs = material.properties?.thresholdReferences || []
      expect(refs.length).toBeGreaterThanOrEqual(3)
      for (const ref of refs) {
        expect(sourceIds.has(ref.sourceRef)).toBe(true)
        expect(String(ref.sourceLocator || '').trim().length).toBeGreaterThan(0)
        expect(ref.verificationStatus).toBe('candidate')
      }
    }

    const silane = registry.requireMaterial('silane-v1')
    expect(silane.properties.exposure.idlhPpm).toBeNull()
    expect(silane.properties.thresholdReferences.some((r) => /idlh/i.test(r.id) || /idlh/i.test(r.label))).toBe(false)

    const cabinet = registry.requireEquipment('gas-cabinet-v1')
    expect(cabinet.components).toHaveLength(5)
    expect(cabinet.hazopRules.length).toBeGreaterThanOrEqual(4)
    expect(cabinet.hazopRules.every((rule) => Array.isArray(rule.evidenceRefs) && rule.evidenceRefs.length > 0 && sourceIds.has(rule.sourceRef))).toBe(true)
  })
})
