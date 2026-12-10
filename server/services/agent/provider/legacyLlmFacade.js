import { collectProviderResponse } from './normalize.js'

/**
 * Calls the legacy text-only LLM path through the new Provider adapters.
 *
 * - If the resolver selects a provider, calls createResponse with a minimal
 *   system+user message pair and collects the text via collectProviderResponse.
 * - If no provider is available (resolver throws or returns nullish), returns
 *   null so callers fall back to their existing local-statistics path.
 * - Never leaks Authorization headers, full upstream error payloads, or secrets;
 *   only the sanitized error message propagates as a thrown Error.
 *
 * @param {object} options
 * @param {string} options.systemPrompt
 * @param {string} options.userPrompt
 * @param {function} options.providerResolver - (run?) => ProviderAdapter
 * @returns {Promise<string|null>} the LLM text, or null if no provider available
 */
export async function callLegacyLlm({ systemPrompt, userPrompt, providerResolver } = {}) {
  if (typeof providerResolver !== 'function') return null

  let provider
  try {
    provider = providerResolver()
  } catch (error) {
    return null
  }
  if (!provider || typeof provider.createResponse !== 'function') return null

  const iterable = provider.createResponse({
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ],
    tools: []
  })

  const collected = await collectProviderResponse(iterable)

  if (collected.error) {
    throw new Error(collected.error.message || 'LLM request failed')
  }

  return collected.text || null
}
