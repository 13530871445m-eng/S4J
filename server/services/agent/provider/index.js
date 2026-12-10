import { normalizeCapabilities } from './capabilities.js'
import { collectProviderResponse } from './normalize.js'
import { createMockProvider } from './mock.js'
import { createOpenAiResponsesProvider } from './openaiResponses.js'
import { createOpenAiChatCompletionsProvider } from './openaiChatCompletions.js'
import { createOpenAiCompatibleProvider } from './openaiCompatible.js'
import { createOllamaProvider } from './ollama.js'
import { AgentError, AGENT_ERROR_CODES } from '../errors.js'

const PROVIDER_FACTORIES = Object.freeze({
  mock: createMockProvider,
  'openai-responses': createOpenAiResponsesProvider,
  'openai-chat': createOpenAiChatCompletionsProvider,
  'openai-compatible': createOpenAiCompatibleProvider,
  ollama: createOllamaProvider
})

const LOCAL_PROVIDER_TYPES = new Set(['mock', 'ollama'])

// Provider 默认能力（与各 Adapter 内部默认保持一致），用于选择阶段的能力校验，
// 避免在仅做能力筛选时提前解析云端密钥。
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
  return LOCAL_PROVIDER_TYPES.has(profile.providerType)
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

function buildProvider(profile, secretStore, fetchImpl) {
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
  return factory({ profile, apiKey, fetchImpl })
}

export function createProviderResolver({ profiles = [], secretStore, fetchImpl } = {}) {
  const profileList = Array.isArray(profiles) ? profiles : []

  function resolve({ requiredCapabilities = [], egressMode = 'cloud-redacted' } = {}) {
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
    const provider = buildProvider(profile, secretStore, fetchImpl)
    return { profile, provider }
  }

  async function testProfile(profileId) {
    const profile = profileList.find((p) => p.id === profileId)
    if (!profile) {
      return { profileId, reachable: false, model: null, capabilities: null }
    }
    let capabilities = null
    let reachable = false
    try {
      const provider = buildProvider(profile, secretStore, fetchImpl)
      capabilities = provider.getCapabilities()
      const iterable = provider.createResponse({
        messages: [{ role: 'user', content: 'Respond with OK' }],
        tools: []
      })
      const collected = await collectProviderResponse(iterable)
      reachable = collected.finishReason !== 'error' && collected.error === null
    } catch (error) {
      reachable = false
    }
    return {
      profileId: profile.id,
      reachable,
      model: profile.model,
      capabilities
    }
  }

  return { resolve, testProfile }
}
