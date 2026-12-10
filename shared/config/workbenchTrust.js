export const RESULT_STATUS = Object.freeze({
  QUALIFIED: 'qualified',
  INTERNALLY_VALIDATED: 'internally-validated',
  RESEARCH: 'research',
  DATA_INSUFFICIENT: 'data-insufficient',
  DISABLED: 'disabled',
  PARTIAL: 'partial',
  FAILED: 'failed'
})

export const SOURCE_LEVEL = Object.freeze({
  A: 'A',
  B: 'B',
  C: 'C',
  D: 'D'
})

const REQUIRED_EVIDENCE_FIELDS = Object.freeze([
  'id',
  'evidenceKind',
  'sourceType',
  'sourceRef',
  'sourceField',
  'text',
  'extractionMethod',
  'validationStatus'
])

export function validateEvidenceRecord(record = {}) {
  for (const key of REQUIRED_EVIDENCE_FIELDS) {
    if (!String(record[key] ?? '').trim()) {
      throw new Error(`EvidenceRecord.${key} is required`)
    }
  }

  const validationStatus = String(record.validationStatus)
  if (![
    RESULT_STATUS.QUALIFIED,
    RESULT_STATUS.INTERNALLY_VALIDATED,
    RESULT_STATUS.RESEARCH,
    RESULT_STATUS.DATA_INSUFFICIENT
  ].includes(validationStatus)) {
    throw new Error(`EvidenceRecord.validationStatus is invalid: ${validationStatus}`)
  }

  return Object.freeze({
    ...record,
    id: String(record.id),
    sourceRef: String(record.sourceRef),
    caseIds: Array.isArray(record.caseIds) ? record.caseIds.map(String) : [],
    observedAt: record.observedAt == null ? null : String(record.observedAt),
    validationStatus
  })
}
