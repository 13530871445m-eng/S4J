let fieldSequence = 0

export function nextFieldId(prefix = 's4j-field') {
  fieldSequence += 1
  return `${prefix}-${fieldSequence}`
}
