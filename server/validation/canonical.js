import { createHash } from 'node:crypto'

function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalValue(value[key])]))
}

export function canonicalStringify(value) {
  return JSON.stringify(canonicalValue(value))
}

export function sha256Text(value) {
  return createHash('sha256').update(String(value), 'utf8').digest('hex')
}
