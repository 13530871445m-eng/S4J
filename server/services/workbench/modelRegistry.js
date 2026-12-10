import { RESULT_STATUS } from '../../../shared/config/workbenchTrust.js'
import { decideReleaseStatus } from '../trust/releaseGate.js'

export function createModelRegistry(records = [], sourceRegistry) {
  if (!sourceRegistry || typeof sourceRegistry.get !== 'function') {
    throw new Error('Model registry requires a source registry')
  }

  const frozen = records.map((input) => {
    const id = String(input?.id ?? '').trim()
    const task = String(input?.task ?? '').trim()
    if (!id) throw new Error('ModelRecord.id is required')
    if (!task) throw new Error(`ModelRecord.task is required: ${id}`)
    return Object.freeze({
      ...input,
      id,
      task,
      references: Array.isArray(input.references) ? input.references.map(String) : [],
      releaseStatus: decideReleaseStatus({
        claimedStatus: input.releaseStatus || RESULT_STATUS.RESEARCH,
        validationReportId: input.validationReportId || null,
        internallyValidated: input.internallyValidated === true,
        externalReview: input.externalReview === true,
        degraded: input.degraded === true,
        sampleCount: input.sampleCount,
        smallSampleThreshold: input.smallSampleThreshold
      }),
      validationReportId: input.validationReportId || null
    })
  })

  return Object.freeze({
    get(id) {
      return frozen.find((record) => record.id === String(id)) || null
    },
    list() {
      return [...frozen]
    },
    resolveForRelease(task) {
      return frozen.find((record) =>
        record.task === String(task) &&
        record.releaseStatus === RESULT_STATUS.QUALIFIED &&
        Boolean(record.validationReportId) &&
        record.references.length > 0 &&
        record.references.every((sourceId) => Boolean(sourceRegistry.get(sourceId)))
      ) || null
    }
  })
}
