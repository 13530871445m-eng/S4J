import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createProviderResolver } from '../services/agent/provider/index.js'
import { AgentError, AGENT_ERROR_CODES } from '../services/agent/errors.js'

function makeProfile(overrides = {}) {
  return {
    id: 'p1',
    name: 'test',
    providerType: 'mock',
    baseUrl: '',
    model: 'mock-1',
    secretRef: '',
    capabilityOverrides: {},
    isPrimary: false,
    isFallback: false,
    enabled: true,
    ...overrides
  }
}

function makeSecretStore(secrets = {}) {
  return {
    resolve: vi.fn((ref) => secrets[ref] || (ref ? `key-for-${ref}` : ''))
  }
}

const PROFILES = [
  makeProfile({ id: 'openai-1', name: 'OpenAI', providerType: 'openai-responses', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o', secretRef: 'ref-openai', capabilityOverrides: { nativeToolCalling: true, jsonSchema: true }, isPrimary: true }),
  makeProfile({ id: 'ollama-1', name: 'Ollama', providerType: 'ollama', baseUrl: '', model: 'llama3', secretRef: '', capabilityOverrides: { nativeToolCalling: false }, isPrimary: false, isFallback: true }),
  makeProfile({ id: 'mock-1', name: 'Mock', providerType: 'mock', baseUrl: '', model: 'mock-1', secretRef: '', capabilityOverrides: {}, isPrimary: false, isFallback: true })
]

describe('provider resolver — selection', () => {
  it('selects the primary profile first', () => {
    const resolver = createProviderResolver({
      profiles: PROFILES,
      secretStore: makeSecretStore(),
      fetchImpl: vi.fn()
    })
    const { profile } = resolver.resolve({ requiredCapabilities: [], egressMode: 'cloud-redacted' })
    expect(profile.id).toBe('openai-1')
  })

  it('selects fallback when primary lacks required capabilities', () => {
    const resolver = createProviderResolver({
      profiles: [
        makeProfile({ id: 'ollama-1', providerType: 'ollama', isPrimary: true, capabilityOverrides: { nativeToolCalling: false } }),
        makeProfile({ id: 'openai-1', providerType: 'openai-responses', isPrimary: false, isFallback: true, capabilityOverrides: { nativeToolCalling: true } })
      ],
      secretStore: makeSecretStore(),
      fetchImpl: vi.fn()
    })
    const { profile } = resolver.resolve({ requiredCapabilities: ['nativeToolCalling'], egressMode: 'cloud-redacted' })
    expect(profile.id).toBe('openai-1')
  })

  it('returns a provider adapter with getCapabilities and createResponse', () => {
    const resolver = createProviderResolver({
      profiles: PROFILES,
      secretStore: makeSecretStore(),
      fetchImpl: vi.fn()
    })
    const { provider } = resolver.resolve({ requiredCapabilities: [], egressMode: 'cloud-redacted' })
    expect(typeof provider.getCapabilities).toBe('function')
    expect(typeof provider.createResponse).toBe('function')
  })
})

describe('provider resolver — egress enforcement', () => {
  it('cloud-blocked only selects local providers', () => {
    const resolver = createProviderResolver({
      profiles: PROFILES,
      secretStore: makeSecretStore(),
      fetchImpl: vi.fn()
    })
    const { profile } = resolver.resolve({ requiredCapabilities: [], egressMode: 'cloud-blocked' })
    expect(profile.providerType).toBe('ollama')
  })

  it('local-raw prefers local when available', () => {
    const resolver = createProviderResolver({
      profiles: PROFILES,
      secretStore: makeSecretStore(),
      fetchImpl: vi.fn()
    })
    const { profile } = resolver.resolve({ requiredCapabilities: [], egressMode: 'local-raw' })
    expect(profile.providerType).toBe('ollama')
  })

  it('local-raw allows cloud when no local provider exists', () => {
    const resolver = createProviderResolver({
      profiles: [
        makeProfile({ id: 'openai-1', providerType: 'openai-responses', isPrimary: true, secretRef: 'ref1' })
      ],
      secretStore: makeSecretStore(),
      fetchImpl: vi.fn()
    })
    const { profile } = resolver.resolve({ requiredCapabilities: [], egressMode: 'local-raw' })
    expect(profile.id).toBe('openai-1')
  })

  it('throws EGRESS_BLOCKED when cloud-blocked has no local providers', () => {
    const resolver = createProviderResolver({
      profiles: [
        makeProfile({ id: 'openai-1', providerType: 'openai-responses', isPrimary: true, secretRef: 'ref1' })
      ],
      secretStore: makeSecretStore(),
      fetchImpl: vi.fn()
    })
    expect(() => resolver.resolve({ requiredCapabilities: [], egressMode: 'cloud-blocked' }))
      .toThrow(AgentError)
    try {
      resolver.resolve({ requiredCapabilities: [], egressMode: 'cloud-blocked' })
    } catch (error) {
      expect(error.code).toBe(AGENT_ERROR_CODES.EGRESS_BLOCKED)
    }
  })

  it('throws PROVIDER_CAPABILITY_MISSING when no profile meets requirements', () => {
    const resolver = createProviderResolver({
      profiles: [
        makeProfile({ id: 'ollama-1', providerType: 'ollama', isPrimary: true, capabilityOverrides: { nativeToolCalling: false } })
      ],
      secretStore: makeSecretStore(),
      fetchImpl: vi.fn()
    })
    expect(() => resolver.resolve({ requiredCapabilities: ['nativeToolCalling'], egressMode: 'cloud-redacted' }))
      .toThrow(AgentError)
    try {
      resolver.resolve({ requiredCapabilities: ['nativeToolCalling'], egressMode: 'cloud-redacted' })
    } catch (error) {
      expect(error.code).toBe(AGENT_ERROR_CODES.PROVIDER_CAPABILITY_MISSING)
    }
  })
})

describe('provider resolver — disabled profiles', () => {
  it('skips disabled profiles', () => {
    const resolver = createProviderResolver({
      profiles: [
        makeProfile({ id: 'p1', providerType: 'mock', isPrimary: true, enabled: false }),
        makeProfile({ id: 'p2', providerType: 'mock', isPrimary: false, isFallback: true, enabled: true })
      ],
      secretStore: makeSecretStore(),
      fetchImpl: vi.fn()
    })
    const { profile } = resolver.resolve({ requiredCapabilities: [], egressMode: 'cloud-redacted' })
    expect(profile.id).toBe('p2')
  })
})

describe('provider resolver — testProfile', () => {
  it('returns redacted results without exposing secrets', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve({
      ok: true,
      status: 200,
      headers: new Headers(),
      body: new ReadableStream({
        start(controller) {
          const encoder = new TextEncoder()
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: {"choices":[{"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'))
          controller.close()
        }
      }),
      json: () => Promise.resolve({})
    }))

    const resolver = createProviderResolver({
      profiles: [
        makeProfile({ id: 'openai-1', providerType: 'openai-chat', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o', secretRef: 'ref-secret', isPrimary: true })
      ],
      secretStore: makeSecretStore({ 'ref-secret': 'sk-super-secret' }),
      fetchImpl
    })

    const result = await resolver.testProfile('openai-1')
    expect(result.reachable).toBe(true)
    expect(result.model).toBe('gpt-4o')
    expect(result.capabilities).toBeDefined()
    expect(JSON.stringify(result)).not.toContain('sk-super-secret')
    expect(JSON.stringify(result)).not.toContain('ref-secret')
  })

  it('returns reachable false on failure without exposing upstream details', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve({
      ok: false,
      status: 401,
      headers: new Headers({ 'x-sensitive': 'secret' }),
      body: null,
      json: () => Promise.resolve({ error: { message: 'invalid key' } })
    }))

    const resolver = createProviderResolver({
      profiles: [
        makeProfile({ id: 'openai-1', providerType: 'openai-chat', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o', secretRef: 'ref-secret', isPrimary: true })
      ],
      secretStore: makeSecretStore({ 'ref-secret': 'sk-secret' }),
      fetchImpl
    })

    const result = await resolver.testProfile('openai-1')
    expect(result.reachable).toBe(false)
    expect(JSON.stringify(result)).not.toContain('sk-secret')
    expect(JSON.stringify(result)).not.toContain('x-sensitive')
  })
})
