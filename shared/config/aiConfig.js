/**
 * S4J AI 配置（v1.2 C5 修订）
 *
 * reasoningEffort 仅对 OpenAI o 系列（o1/o3/o4-mini 等）推理模型有效；
 * 对 gpt-4o / gpt-4-turbo 等非推理模型传该参数会被忽略甚至触发 400。
 * 故提供 shouldUseReasoningEffort(model) 让调用方动态决定是否传该字段。
 */

export const DEFAULT_AI_CONFIG = {
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  model: process.env.OPENAI_MODEL || '',
  apiKey: process.env.OPENAI_API_KEY || '',
  reasoningEffort: 'medium'
}

/**
 * 支持 reasoning_effort 参数的 OpenAI 模型前缀清单
 * 参考: https://platform.openai.com/docs/guides/reasoning
 */
const REASONING_MODEL_PREFIXES = ['o1', 'o3', 'o4']

/**
 * 判断当前 model 是否支持 reasoning_effort 参数
 * 仅 o 系列（o1/o1-mini/o1-preview/o3/o3-mini/o4-mini 等）推理模型支持
 *
 * @param {string} model 模型名（如 'o3-mini' / 'gpt-4o'）
 * @returns {boolean}
 */
export function shouldUseReasoningEffort(model = '') {
  const lower = String(model || '').toLowerCase()
  // 精确前缀匹配：o1 / o3 / o4 后跟 '-' 或 '' 或 'mini'
  return REASONING_MODEL_PREFIXES.some(
    (prefix) => lower === prefix || lower.startsWith(`${prefix}-`)
  )
}

/**
 * 构造传给 OpenAI API 的请求参数，按需注入 reasoning_effort
 * 避免在非推理模型上误传导致 400 错误
 *
 * @param {{model?:string, reasoningEffort?:string}} config
 * @returns {Record<string, unknown>} 实际应附加到 API 请求的参数（可能为空对象）
 */
export function buildReasoningEffortParam(config = {}) {
  const model = config.model || DEFAULT_AI_CONFIG.model
  const effort = config.reasoningEffort || DEFAULT_AI_CONFIG.reasoningEffort
  if (!shouldUseReasoningEffort(model)) return {}
  if (!effort) return {}
  // OpenAI 推理模型仅接受 'low' | 'medium' | 'high'
  const valid = ['low', 'medium', 'high']
  const normalized = String(effort).toLowerCase()
  return { reasoning_effort: valid.includes(normalized) ? normalized : 'medium' }
}
