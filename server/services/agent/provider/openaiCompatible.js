import { createOpenAiChatCompletionsProvider } from './openaiChatCompletions.js'

const COMPATIBLE_DEFAULT_CAPABILITIES = {
  nativeToolCalling: false,
  parallelToolCalls: false,
  jsonSchema: false,
  streamingText: true,
  streamingToolArgs: false,
  reasoningControl: false,
  usageReporting: false,
  maxContextTokens: 32768
}

export function createOpenAiCompatibleProvider({ profile, apiKey, fetchImpl, capabilities, egressMode, timeoutMs } = {}) {
  if (!profile) throw new TypeError('profile is required')
  const mergedCapabilities = {
    ...COMPATIBLE_DEFAULT_CAPABILITIES,
    ...(profile.capabilityOverrides || {}),
    ...(capabilities || {})
  }
  return createOpenAiChatCompletionsProvider({
    profile,
    apiKey,
    fetchImpl,
    capabilities: mergedCapabilities,
    egressMode,
    timeoutMs
  })
}
