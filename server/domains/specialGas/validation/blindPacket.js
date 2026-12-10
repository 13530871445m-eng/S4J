function nextRandom(state) {
  let value = state.value + 0x6D2B79F5
  let result = Math.imul(value ^ value >>> 15, 1 | value)
  result ^= result + Math.imul(result ^ result >>> 7, 61 | result)
  state.value = value
  return ((result ^ result >>> 14) >>> 0) / 4294967296
}

export function buildBlindPacket(manifest, { roundKey, seed = 20260714 } = {}) {
  const state = { value: Number(seed) >>> 0 }
  const cases = [...(manifest.cases || [])]
  for (let index = cases.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(nextRandom(state) * (index + 1))
    ;[cases[index], cases[swap]] = [cases[swap], cases[index]]
  }
  return {
    projectId: manifest.projectId,
    roundKey,
    handbookVersion: 'handbook-v1',
    cases: cases.map(({ caseId, materialId, scenarioType, scenario }) => ({ caseId, materialId, scenarioType, scenario: scenario || {} }))
  }
}

