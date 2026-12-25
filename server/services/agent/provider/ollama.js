import { createOpenAiChatCompletionsProvider } from './openaiChatCompletions.js'
import { isLoopbackUrl } from '../egressSanitizer.js'

const OLLAMA_DEFAULT_BASE_URL = 'http://127.0.0.1:11434/v1'

const OLLAMA_DEFAULT_CAPABILITIES = {
  nativeToolCalling: false,
  parallelToolCalls: false,
  jsonSchema: false,
  streamingText: true,
  streamingToolArgs: false,
  reasoningControl: false,
  usageReporting: false,
  maxContextTokens: 8192
}

export function createOllamaProvider({ profile, apiKey, fetchImpl, capabilities, egressMode, timeoutMs } = {}) {
  if (!profile) throw new TypeError('profile is required')
  const effectiveProfile = {
    ...profile,
    baseUrl: profile.baseUrl || OLLAMA_DEFAULT_BASE_URL
  }
  const mergedCapabilities = {
    ...OLLAMA_DEFAULT_CAPABILITIES,
    ...(profile.capabilityOverrides || {}),
    ...(capabilities || {})
  }
  const provider = createOpenAiChatCompletionsProvider({
    profile: effectiveProfile,
    apiKey,
    fetchImpl,
    capabilities: mergedCapabilities,
    egressMode,
    timeoutMs
  })
  return { ...provider, local: isLoopbackUrl(effectiveProfile.baseUrl) }
}
