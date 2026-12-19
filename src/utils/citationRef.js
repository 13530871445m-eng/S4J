const ACCIDENT_REF = /(?:^|[\s[(])(?:accident|case|事故|案例)\s*[:#：]\s*(\d+)\b/i

export function parseAccidentCitation(reference) {
  const match = String(reference || '').match(ACCIDENT_REF)
  return match ? match[1] : null
}
