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
  const normalized = normalizeText(value).replace(/[,，]/g, '')
  if (!normalized || normalized === '/') {
    return null
  }
  const match = normalized.match(/(-?\d+(?:\.\d+)?)\s*(亿元|亿|万元|万|元)?/)
  if (!match) return null
  const amount = Number(match[1])
  if (!Number.isFinite(amount)) return null
  const unit = match[2] || ''
  if (unit.startsWith('亿')) return amount * 10000
  if (unit === '元') return amount / 10000
  return amount
}

export const avgField = (items, field) => {
  if (!items || items.length === 0) return 0
  return items.reduce((sum, item) => sum + toSafeNumber(item[field]), 0) / items.length
}

export const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(Number(v)) ? Number(v) : 0))
