import { describe, expect, it } from 'vitest'
import {
  RESULT_STATUS,
  SOURCE_LEVEL,
  validateEvidenceRecord
} from '../../shared/config/workbenchTrust.js'
import { createSourceRegistry } from '../services/workbench/sourceRegistry.js'
import { createModelRegistry } from '../services/workbench/modelRegistry.js'

describe('workbench trust registries', () => {
  it('exposes only the approved public result states', () => {
    expect(Object.values(RESULT_STATUS)).toEqual([
      'qualified',
      'internally-validated',
      'research',
      'data-insufficient',
      'disabled',
      'partial',
      'failed'
    ])
    expect(Object.values(SOURCE_LEVEL)).toEqual(['A', 'B', 'C', 'D'])
  })

  it('rejects evidence without a resolvable source reference', () => {
    expect(() => validateEvidenceRecord({
      id: 'evidence-1',
      evidenceKind: 'case-field',
      sourceType: 'database',
      sourceRef: '',
      sourceField: '直接原因',
      text: '阀门泄漏',
      extractionMethod: 'structured-field-v1',
      validationStatus: 'research'
    })).toThrow(/sourceRef/)
  })

  it('normalizes case ids while preserving explicit validation status', () => {
    expect(validateEvidenceRecord({
      id: 'evidence-2',
      evidenceKind: 'case-field',
      sourceType: 'database',
      sourceRef: 'case:7',
      sourceField: '直接原因',
      text: '阀门泄漏',
      caseIds: [7],
      observedAt: null,
      extractionMethod: 'structured-field-v1',
      validationStatus: 'research'
    })).toMatchObject({ caseIds: ['7'], validationStatus: 'research' })
  })

  it('does not release a model that only claims qualified', () => {
    const sources = createSourceRegistry([
      { id: 'source-a', level: 'A', title: 'Primary source' }
    ])
    const models = createModelRegistry([
      {
        id: 'trace-v1',
        task: 'trace',
        references: ['source-a'],
        releaseStatus: 'qualified',
        validationReportId: 'validation-trace-v1'
      }
    ], sources)

    expect(models.get('trace-v1').releaseStatus).toBe('research')
    expect(models.resolveForRelease('trace')).toBeNull()
  })

  it('does not release a model without a validation report', () => {
    const sources = createSourceRegistry([
      {
        id: 'rasmussen-1997-accimap',
        level: 'A',
        title: 'Risk management in a dynamic society: a modelling problem'
      }
    ])
    const models = createModelRegistry([
      {
        id: 'trace-v1',
        task: 'trace',
        references: ['rasmussen-1997-accimap'],
        releaseStatus: 'qualified',
        validationReportId: null
      }
    ], sources)

    expect(models.resolveForRelease('trace')).toBeNull()
  })

  it('releases only models with qualified status, validation and registered references', () => {
    const sources = createSourceRegistry([
      { id: 'source-a', level: 'A', title: 'Primary source' }
    ])
    const models = createModelRegistry([
      {
        id: 'trace-v1',
        task: 'trace',
        references: ['source-a'],
        releaseStatus: 'qualified',
        validationReportId: 'validation-trace-v1',
        internallyValidated: true,
        externalReview: true
      },
      {
        id: 'trace-v2',
        task: 'trace',
        references: ['missing-source'],
        releaseStatus: 'qualified',
        validationReportId: 'validation-trace-v2',
        internallyValidated: true,
        externalReview: true
      }
    ], sources)

    expect(models.resolveForRelease('trace')).toMatchObject({ id: 'trace-v1' })
  })
})
