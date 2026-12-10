import { validateEvidenceRecord } from '../../../shared/config/workbenchTrust.js'

const EVIDENCE_FIELDS = Object.freeze([
  ['事故名称', 'case-field'],
  ['事故类型', 'case-field'],
  ['工艺设备', 'case-field'],
  ['工艺操作', 'case-field'],
  ['运营阶段', 'case-field'],
  ['直接原因', 'report-span'],
  ['间接原因', 'report-span'],
  ['死亡人数', 'case-field'],
  ['受伤人数', 'case-field'],
  ['经济损失', 'case-field']
])

function normalizedText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

export function buildEvidenceRecords(accident = {}, options = {}) {
  const caseId = normalizedText(accident.id)
  const sourceRef = `case:${caseId || 'unknown'}`
  const observedAt = normalizedText(accident.时间 ?? accident.发生时间) || null

  return EVIDENCE_FIELDS.flatMap(([sourceField, evidenceKind]) => {
    const value = normalizedText(accident[sourceField])
    if (!value) return []

    return [validateEvidenceRecord({
      id: `${sourceRef}:${sourceField}`,
      evidenceKind,
      sourceType: 'database',
      sourceRef,
      sourceField,
      text: value,
      caseIds: caseId ? [caseId] : [],
      observedAt,
      extractionMethod: 'structured-field-v1',
      validationStatus: options.validationStatus || 'research',
      algorithmVersion: options.algorithmVersion || 'evidence-1.0.0'
    })]
  })
}
