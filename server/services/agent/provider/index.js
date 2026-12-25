import { normalizeCapabilities } from './capabilities.js'
import { collectProviderResponse } from './normalize.js'
import { createMockProvider } from './mock.js'
import { createOpenAiResponsesProvider } from './openaiResponses.js'
import { createOpenAiChatCompletionsProvider } from './openaiChatCompletions.js'
import { createOpenAiCompatibleProvider } from './openaiCompatible.js'
import { createOllamaProvider } from './ollama.js'
import { isLoopbackUrl } from '../egressSanitizer.js'
import { AgentError, AGENT_ERROR_CODES } from '../errors.js'

const PROVIDER_FACTORIES = Object.freeze({
  mock: createMockProvider,
  'openai-responses': createOpenAiResponsesProvider,
  'openai-chat': createOpenAiChatCompletionsProvider,
  'openai-compatible': createOpenAiCompatibleProvider,
  ollama: createOllamaProvider
})

const PROVIDER_DEFAULT_CAPABILITIES = Object.freeze({
  mock: {
    nativeToolCalling: true, parallelToolCalls: true, jsonSchema: true,
    streamingText: true, streamingToolArgs: true, reasoningControl: false,
    usageReporting: true, maxContextTokens: 128000
  },
  'openai-responses': {
    nativeToolCalling: true, parallelToolCalls: true, jsonSchema: true,
    streamingText: true, streamingToolArgs: true, reasoningControl: false,
    usageReporting: true, maxContextTokens: 128000
  },
  'openai-chat': {
    nativeToolCalling: true, parallelToolCalls: false, jsonSchema: false,
    streamingText: true, streamingToolArgs: false, reasoningControl: false,
    usageReporting: true, maxContextTokens: 32768
  },
  'openai-compatible': {
    nativeToolCalling: false, parallelToolCalls: false, jsonSchema: false,
    streamingText: true, streamingToolArgs: false, reasoningControl: false,
    usageReporting: false, maxContextTokens: 32768
  },
  ollama: {
    nativeToolCalling: false, parallelToolCalls: false, jsonSchema: false,
    streamingText: true, streamingToolArgs: false, reasoningControl: false,
    usageReporting: false, maxContextTokens: 8192
  }
})

function isLocalProfile(profile) {
  if (!profile) return false
  if (profile.providerType === 'mock') return true
  if (profile.providerType === 'ollama') {
    return !profile.baseUrl || isLoopbackUrl(profile.baseUrl)
  }
  return false
}

function effectiveCapabilities(profile) {
  const defaults = PROVIDER_DEFAULT_CAPABILITIES[profile.providerType] || {}
  return normalizeCapabilities({ ...defaults, ...(profile.capabilityOverrides || {}) })
}

function meetsRequirements(profile, requiredCapabilities) {
  if (!Array.isArray(requiredCapabilities) || requiredCapabilities.length === 0) return true
  const caps = effectiveCapabilities(profile)
  return requiredCapabilities.every((key) => caps[key] === true)
}

function sortByPriority(profiles) {
  return [...profiles].sort((a, b) => {
    if (a.isPrimary && !b.isPrimary) return -1
    if (!a.isPrimary && b.isPrimary) return 1
    if (a.isFallback && !b.isFallback) return -1
    if (!a.isFallback && b.isFallback) return 1
    return 0
  })
}

function filterByEgress(profiles, egressMode) {
  if (egressMode === 'cloud-blocked') {
    return profiles.filter(isLocalProfile)
  }
  if (egressMode === 'local-raw') {
    const local = profiles.filter(isLocalProfile)
    return local.length > 0 ? local : profiles
  }
  return profiles
}

function buildProvider(profile, secretStore, fetchImpl, { egressMode, timeoutMs } = {}) {
  const factory = PROVIDER_FACTORIES[profile.providerType]
  if (!factory) {
    throw new AgentError(
      AGENT_ERROR_CODES.PROVIDER_UNAVAILABLE,
      `未注册的 Provider 类型：${profile.providerType}`,
      { statusCode: 500 }
    )
  }
  if (profile.providerType === 'mock') {
    return factory({ script: [] })
  }
  const apiKey = isLocalProfile(profile) ? '' : (secretStore?.resolve(profile.secretRef) || '')
  return factory({ profile, apiKey, fetchImpl, egressMode, timeoutMs })
}

export function createProviderResolver({
  profiles = [],
  profileRepository = null,
  getProfiles = null,
  secretStore,
  fetchImpl,
  defaultEgressMode = 'cloud-redacted',
  timeoutMs
} = {}) {
  const staticProfiles = Array.isArray(profiles) ? profiles : []
  let cachedProfiles = null

  function loadProfiles() {
    if (profileRepository && typeof profileRepository.listProfiles === 'function') {
      if (cachedProfiles === null) {
        try {
          cachedProfiles = profileRepository.listProfiles({ includeDisabled: true }) || []
        } catch {
          return []
        }
      }
      return cachedProfiles
    }
    if (typeof getProfiles === 'function') {
      if (cachedProfiles === null) {
        cachedProfiles = getProfiles() || []
      }
      return cachedProfiles
    }
    return staticProfiles
  }

  function invalidate() {
    cachedProfiles = null
  }

  function findProfile(profileId) {
    if (profileRepository && typeof profileRepository.getProfile === 'function') {
      try {
        const direct = profileRepository.getProfile(profileId)
        if (direct) return direct
      } catch {
        // fall back to list lookup
      }
    }
    return loadProfiles().find((p) => p.id === profileId) || null
  }

  function resolve({ requiredCapabilities = [], egressMode = defaultEgressMode } = {}) {
    // Always refresh when backed by a dynamic repository so out-of-band CRUD is immediately visible.
    if (profileRepository || typeof getProfiles === 'function') {
      cachedProfiles = null
    }
    const profileList = loadProfiles()
    const enabled = profileList.filter((p) => p.enabled !== false)
    const egressFiltered = filterByEgress(enabled, egressMode)
    if (egressFiltered.length === 0) {
      throw new AgentError(
        AGENT_ERROR_CODES.EGRESS_BLOCKED,
        '当前出网策略下没有可用的 Provider。',
        { statusCode: 403 }
      )
    }
    const sorted = sortByPriority(egressFiltered)
    const capable = sorted.filter((p) => meetsRequirements(p, requiredCapabilities))
    if (capable.length === 0) {
      throw new AgentError(
        AGENT_ERROR_CODES.PROVIDER_CAPABILITY_MISSING,
        '没有 Provider 满足所需能力。',
        { statusCode: 503 }
      )
    }
    const profile = capable[0]
    const provider = buildProvider(profile, secretStore, fetchImpl, { egressMode, timeoutMs })
    return { profile, provider }
  }

  async function testProfile(profileId) {
    if (profileRepository || typeof getProfiles === 'function') {
      cachedProfiles = null
    }
    const profile = findProfile(profileId)
    if (!profile) {
      return { profileId, reachable: false, model: null, capabilities: null }
    }
    let capabilities = null
    let reachable = false
    try {
      const provider = buildProvider(profile, secretStore, fetchImpl, { egressMode: defaultEgressMode, timeoutMs })
      capabilities = provider.getCapabilities()
      const iterable = provider.createResponse({
        messages: [{ role: 'user', content: 'Respond with OK' }],
        tools: []
      })
      const collected = await collectProviderResponse(iterable)
      reachable = collected.finishReason !== 'error' && collected.error === null
    } catch {
      reachable = false
    }
    return {
      profileId: profile.id,
      reachable,
      model: profile.model,
      capabilities
    }
  }

  return { resolve, testProfile, invalidate, refresh: invalidate }
}
