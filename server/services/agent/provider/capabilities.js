const DEFAULT_MAX_CONTEXT_TOKENS = 32768

const DEFAULT_CAPABILITIES = Object.freeze({
  nativeToolCalling: false,
  parallelToolCalls: false,
  jsonSchema: false,
  streamingText: false,
  streamingToolArgs: false,
  reasoningControl: false,
  usageReporting: false,
  maxContextTokens: DEFAULT_MAX_CONTEXT_TOKENS
})

const CAPABILITY_KEYS = Object.keys(DEFAULT_CAPABILITIES)

function coerceMaxContextTokens(value) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_MAX_CONTEXT_TOKENS
  return Math.floor(num)
}

export function normalizeCapabilities(input = {}) {
  const source = input && typeof input === 'object' ? input : {}
  const result = {}
  for (const key of CAPABILITY_KEYS) {
    if (key === 'maxContextTokens') {
      result[key] = key in source ? coerceMaxContextTokens(source[key]) : DEFAULT_CAPABILITIES[key]
    } else if (key in source) {
      result[key] = Boolean(source[key])
    } else {
      result[key] = DEFAULT_CAPABILITIES[key]
    }
  }
  return Object.freeze(result)
}

export const PROVIDER_CAPABILITY_DEFAULTS = DEFAULT_CAPABILITIES
