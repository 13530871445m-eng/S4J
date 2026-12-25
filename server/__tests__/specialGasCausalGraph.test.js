import { describe, expect, it } from 'vitest'
import { buildSpecialGasCausalGraph } from '../domains/specialGas/calculators/causalGraphBuilder.js'

describe('special gas causal graph', () => {
  it('creates evidence-bound nodes and scientifically accurate directed edge semantics', () => {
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
    expect(graph.edges.every((edge) => ['causes', 'enables', 'governs', 'detects', 'triggers', 'isolates', 'prevents', 'mitigates'].includes(edge.relation))).toBe(true)

    expect(graph.edges).toEqual(expect.arrayContaining([
      { source: 'release:source', target: 'consequence:threshold', relation: 'causes' },
      { source: 'management:review', target: 'equipment:gas-cabinet-v1', relation: 'governs' },
      { source: 'barrier:ipl-1', target: 'barrier:shutdown', relation: 'triggers' },
      { source: 'barrier:ipl-1', target: 'release:source', relation: 'detects' },
      { source: 'barrier:shutdown', target: 'release:source', relation: 'isolates' },
      { source: 'barrier:shutdown', target: 'consequence:threshold', relation: 'mitigates' },
      { source: 'barrier:ipl-1', target: 'consequence:threshold', relation: 'mitigates' }
    ]))
  })
})
