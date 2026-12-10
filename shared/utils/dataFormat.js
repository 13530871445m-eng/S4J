export const normalizeText = (value) => String(value ?? '').replace(/\u00A0/g, ' ').trim()

export const toSafeNumber = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  const normalized = normalizeText(value)
  if (!normalized || normalized === '/') {
    return 0
  }
  const number = Number(normalized.replace(/[^\d.-]/g, ''))
  return Number.isFinite(number) ? number : 0
}

export const parseEconomicLoss = (value) => {
  const normalized = normalizeText(value)
  if (!normalized || normalized === '/') {
    return null
  }
  const number = Number(normalized.replace(/[^\d.-]/g, ''))
  if (!Number.isFinite(number)) {
    return null
  }
  return normalized.includes('元') && !normalized.includes('万') ? number / 10000 : number
}

export const avgField = (items, field) => {
  if (!items || items.length === 0) return 0
  return items.reduce((sum, item) => sum + toSafeNumber(item[field]), 0) / items.length
}

export const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(Number(v)) ? Number(v) : 0))
