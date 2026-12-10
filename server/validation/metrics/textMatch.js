export function normalizeForTraceMatch(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, '')
}

function bigramCounts(value) {
  const counts = new Map()
  for (let index = 0; index < value.length - 1; index += 1) {
    const bigram = value.slice(index, index + 2)
    counts.set(bigram, (counts.get(bigram) || 0) + 1)
  }
  return counts
}

export function characterBigramDice(left, right) {
  const normalizedLeft = normalizeForTraceMatch(left)
  const normalizedRight = normalizeForTraceMatch(right)
  if (!normalizedLeft || !normalizedRight) return 0
  if (normalizedLeft === normalizedRight) return 1
  if (normalizedLeft.length < 2 || normalizedRight.length < 2) return 0
  const leftCounts = bigramCounts(normalizedLeft)
  const rightCounts = bigramCounts(normalizedRight)
  let overlap = 0
  for (const [bigram, count] of leftCounts) overlap += Math.min(count, rightCounts.get(bigram) || 0)
  return (2 * overlap) / ((normalizedLeft.length - 1) + (normalizedRight.length - 1))
}
