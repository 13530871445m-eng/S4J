function isAllowedRelease(row) {
  if (row.report_type === 'internal') {
    return row.release_status === 'internally-validated'
      && row.run_status === 'internally-validated'
      && Number(row.exit_code) === 0
  }
  return row.report_type === 'external' && row.release_status === 'qualified'
}

export function createModelReleaseRegistry(db) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A SQLite database is required')

  function list() {
    return db.prepare(`
      SELECT m.*, r.report_type, r.status report_status, r.released_at report_released_at,
        v.status run_status, v.exit_code,
        v.dataset_signature run_dataset_signature,
        v.algorithm_version run_algorithm_version,
        v.feature_schema_version run_feature_schema_version
      FROM model_releases m
      JOIN validation_reports r ON r.id = m.validation_report_id
      JOIN validation_runs v ON v.id = r.run_id
      WHERE r.status = 'released' AND r.released_at IS NOT NULL
      ORDER BY m.model_id, m.model_version
    `).all().filter((row) => (
      isAllowedRelease(row)
      && row.dataset_signature === row.run_dataset_signature
      && row.algorithm_version === row.run_algorithm_version
      && row.feature_schema_version === row.run_feature_schema_version
    ))
  }

  function overlay(records = [], { datasetSignature } = {}) {
    const releases = new Map(list().map((row) => [`${row.model_id}@${row.model_version}`, row]))
    return records.map((record) => {
      const release = releases.get(`${record.id}@${record.version}`)
      if (!release || (datasetSignature && release.dataset_signature !== datasetSignature)) return { ...record }
      const releaseStatus = release.release_status
      return {
        ...record,
        releaseStatus,
        internallyValidated: releaseStatus === 'internally-validated' || releaseStatus === 'qualified',
        externalReview: release.report_type === 'external' && releaseStatus === 'qualified',
        validationReportId: release.validation_report_id,
        datasetSignature: release.dataset_signature,
        algorithmVersion: release.algorithm_version,
        featureSchemaVersion: release.feature_schema_version,
        validatedAt: release.released_at
      }
    })
  }

  return Object.freeze({ list, overlay })
}

export { isAllowedRelease }
