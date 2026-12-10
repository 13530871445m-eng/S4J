import { randomUUID as systemRandomUUID } from 'node:crypto'

export function buildEvidenceRecords(runId, result, { randomUUID = systemRandomUUID } = {}) {
  const sections = ['release', 'concentration', 'interlock', 'fmea', 'hazop', 'lopa', 'consequence']
  return sections.map((section) => ({
    id: randomUUID(),
    runId,
    evidenceKind: 'calculation-output',
    sourceRef: 'special-gas-model',
    sourceLocator: `result.${section}`,
    text: `特气分析结果 ${section}`,
    validationStatus: 'candidate',
    payload: { section, value: result[section] || null }
  }))
}
