const UNIT_GROUPS = Object.freeze({
  pressure: { Pa: 1, kPa: 1e3, MPa: 1e6, bar: 1e5 },
  length: { m: 1, mm: 1e-3 },
  volume: { m3: 1, L: 1e-3 },
  flow: { 'm3/s': 1, 'm3/h': 1 / 3600 },
  time: { s: 1, ms: 1e-3 },
  mass: { kg: 1, g: 1e-3 }
})

function unitError(unit) {
  const error = new Error(`不支持的单位: ${unit}`)
  error.code = 'UNIT_NOT_SUPPORTED'
  return error
}

function findUnit(unit) {
  for (const [group, units] of Object.entries(UNIT_GROUPS)) {
    if (Object.prototype.hasOwnProperty.call(units, unit)) return { group, factor: units[unit] }
  }
  if (unit === 'K' || unit === 'C') return { group: 'temperature', factor: 1 }
  return null
}

export function convertQuantity(value, fromUnit, toUnit) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) throw new TypeError(`数量必须是有限数字: ${value}`)
  const from = findUnit(fromUnit)
  const to = findUnit(toUnit)
  if (!from) throw unitError(fromUnit)
  if (!to) throw unitError(toUnit)
  if (from.group !== to.group) throw unitError(`${fromUnit} -> ${toUnit}`)
  if (from.group === 'temperature') {
    const kelvin = fromUnit === 'C' ? numeric + 273.15 : numeric
    return toUnit === 'C' ? kelvin - 273.15 : kelvin
  }
  return numeric * from.factor / to.factor
}

export function quantityToSi(quantity, unit) {
  if (!quantity || typeof quantity !== 'object') {
    const error = new Error(`缺少带单位的数量: ${unit}`)
    error.code = 'INVALID_QUANTITY'
    throw error
  }
  return convertQuantity(quantity.value, quantity.unit, unit)
}

