import { describe, expect, it } from 'vitest'
import { buildSpecialGasCausalGraph } from '../domains/specialGas/calculators/causalGraphBuilder.js'

describe('special gas causal graph', () => {
  it('creates evidence-bound nodes and typed relationships', () => {
    const graph = buildSpecialGasCausalGraph({
      scenario: { id: 's-1', equipmentTemplateId: 'gas-cabinet-v1' },
      fmea: { rows: [{ id: 'fm-1', failureMode: 'connection leak', evidenceRefs: ['e-1'] }] },
      hazop: { deviations: [{ id: 'dev-1', guideword: 'more', evidenceRefs: ['e-1'] }] },
      lopa: { ipls: [{ id: 'ipl-1', independentGroup: 'detector', evidenceRefs: ['e-1'] }] },
      consequence: { thresholdCrossings: [{ id: 'c-1', evidenceRefs: ['e-1'] }] },
      evidence: [{ id: 'e-1', sourceRef: 'catalog-1', sourceLocator: 'row-1' }]
    })
    expect(graph.nodes.map((node) => node.type)).toEqual(expect.arrayContaining(['equipment', 'failure-mode', 'deviation', 'barrier', 'release', 'consequence', 'management']))
    expect(graph.nodes.filter((node) => node.type !== 'equipment').every((node) => node.evidenceRefs.length > 0)).toBe(true)
    expect(graph.edges.every((edge) => ['causes', 'enables', 'detects', 'prevents', 'mitigates'].includes(edge.relation))).toBe(true)
  })
})
