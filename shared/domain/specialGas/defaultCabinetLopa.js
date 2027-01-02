export const DEFAULT_CABINET_LOPA = Object.freeze({
  initiatingFrequencyPerYear: 0.1,
  modifiers: Object.freeze([1]),
  ipls: Object.freeze([
    Object.freeze({ id: 'detector-v1', pfd: 0.1, independentGroup: 'gds' }),
    Object.freeze({ id: 'shutdown-v1', pfd: 0.1, independentGroup: 'esd' }),
    Object.freeze({ id: 'exhaust-v1', pfd: 0.1, independentGroup: 'lev' })
  ])
})

export function cloneDefaultCabinetLopa() {
  return structuredClone(DEFAULT_CABINET_LOPA)
}

export function resolveCabinetLopa(lopa) {
  if (lopa && lopa.initiatingFrequencyPerYear !== undefined && lopa.initiatingFrequencyPerYear !== null && lopa.initiatingFrequencyPerYear !== '') {
    return lopa
  }
  return cloneDefaultCabinetLopa()
}

export function cabinetLopaHasCommonCause(lopa) {
  if (lopa?.commonCause === true) return true
  const groups = (lopa?.ipls || []).map((layer) => String(layer?.independentGroup || '').trim()).filter(Boolean)
  return groups.length !== new Set(groups).size
}

export function withCabinetLopaCommonCause(lopa, enabled) {
  const next = structuredClone(resolveCabinetLopa(lopa))
  next.commonCause = Boolean(enabled)
  next.ipls = (next.ipls || []).map((layer) => {
    if (layer.id === 'detector-v1' || layer.id === 'shutdown-v1') {
      return { ...layer, independentGroup: enabled ? 'shared-power' : (layer.id === 'detector-v1' ? 'gds' : 'esd') }
    }
    return layer
  })
  return next
}
