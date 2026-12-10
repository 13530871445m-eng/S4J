const REQUIRED_FIELDS = Object.freeze(['scenarioUsability', 'failureModes', 'hazopDeviation', 'barrierIndependence', 'lopaQuantifiability', 'evidenceRefs', 'certainty', 'uncertaintyReasons', 'rationale'])

export function validateSpecialGasAnnotation(annotation) {
  for (const field of REQUIRED_FIELDS) {
    const value = annotation?.[field]
    if (value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)) {
      const error = new Error(`标注缺少必填字段: ${field}`)
      error.code = 'SPECIAL_GAS_ANNOTATION_INVALID'
      throw error
    }
  }
  return Object.freeze(structuredClone(annotation))
}

export { REQUIRED_FIELDS }

