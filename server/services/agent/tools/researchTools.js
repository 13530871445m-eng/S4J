import { COMPUTE_EXECUTION, ok, unavailable } from './toolHelpers.js'
import { normalizeToolResult } from '../contracts.js'
import { AGENT_ERROR_CODES, AgentError } from '../errors.js'
import { registerCausalAgentTools } from './causalTools.js'
import { registerGnnAgentTools } from './gnnTools.js'

const SEMANTIC_MODEL_STATUS = Object.freeze({
  releaseStatus: 'research',
  modelId: 'sbert-similarity',
  modelVersion: '1.0.0'
})

const TREND_MODEL_STATUS = Object.freeze({
  releaseStatus: 'research',
  modelId: 'arima-trend',
  modelVersion: '1.0.0'
})

const SEMANTIC_TEXTS_MAX = 20
const SEMANTIC_TEXT_MAX_CHARS = 4000
const TREND_MIN_POINTS = 5
const TREND_STEPS_MIN = 1
const TREND_STEPS_MAX = 10
const TREND_STEPS_DEFAULT = 3

function partial(data, { evidenceRefs = [], limitations = [], modelStatus = null, artifacts = [], metrics = {} } = {}) {
  return normalizeToolResult({
    status: 'partial',
    data,
    evidenceRefs,
    limitations,
    modelStatus,
    artifacts,
    uiIntents: [],
    metrics,
    error: null
  })
}

function isMissingOrError(result) {
  return !result || result.status === 'missing' || result.status === 'error'
}

function capTexts(texts, maxItems, maxChars) {
  if (!Array.isArray(texts)) return { texts: [], truncated: false, capped: false }
  const capped = texts.length > maxItems
  const sliced = capped ? texts.slice(0, maxItems) : texts
  let truncated = false
  const cleaned = sliced.map((item) => {
    const text = String(item ?? '')
    if (text.length > maxChars) {
      truncated = true
      return text.slice(0, maxChars)
    }
    return text
  })
  return { texts: cleaned, truncated, capped }
}

export function registerResearchAgentTools(registry, deps) {
  // 聚合因果与 GNN 研究工具
  registerCausalAgentTools(registry, deps)
  registerGnnAgentTools(registry, deps)

  registry.register({
    name: 'semantic_compare_texts',
    version: '1.0.0',
    description: '使用 SBERT 语义嵌入对比两组文本（每组最多 20 条、每条最多 4000 字符），返回相似度矩阵。',
    inputSchema: {
      type: 'object',
      properties: {
        textsA: { type: 'array', items: { type: 'string' } },
        textsB: { type: 'array', items: { type: 'string' } }
      },
      required: ['textsA', 'textsB'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        matrix: { type: 'array' },
        model: { type: 'string' },
        counts: { type: 'object' }
      }
    },
    permission: 'analysis.run',
    risk: 'compute',
    execution: COMPUTE_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'research',
    handler: async ({ textsA, textsB }, context) => {
      try {
        if (!Array.isArray(textsA) || !Array.isArray(textsB) || textsA.length === 0 || textsB.length === 0) {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'textsA 与 textsB 必须为非空字符串数组。')
        }

        const cappedA = capTexts(textsA, SEMANTIC_TEXTS_MAX, SEMANTIC_TEXT_MAX_CHARS)
        const cappedB = capTexts(textsB, SEMANTIC_TEXTS_MAX, SEMANTIC_TEXT_MAX_CHARS)

        const result = await deps.runSemanticCompare(
          { textsA: cappedA.texts, textsB: cappedB.texts },
          context
        )

        if (isMissingOrError(result)) {
          return unavailable(
            new Error(result?.message || result?.error || 'SBERT 语义相似度服务不可用。'),
            { limitations: ['sentence_transformers 依赖缺失或服务异常，语义比较不可用。'] }
          )
        }

        const limitations = [
          '语义相似度为研究级模型输出，相似度分数不等于语义等价性。',
          '模型基于多语言 MiniLM，对化工领域术语的敏感度有限。'
        ]
        if (cappedA.capped) limitations.push(`textsA 超过 ${SEMANTIC_TEXTS_MAX} 条上限，仅保留前 ${SEMANTIC_TEXTS_MAX} 条。`)
        if (cappedB.capped) limitations.push(`textsB 超过 ${SEMANTIC_TEXTS_MAX} 条上限，仅保留前 ${SEMANTIC_TEXTS_MAX} 条。`)
        if (cappedA.truncated) limitations.push(`textsA 中存在超过 ${SEMANTIC_TEXT_MAX_CHARS} 字符的文本，已截断。`)
        if (cappedB.truncated) limitations.push(`textsB 中存在超过 ${SEMANTIC_TEXT_MAX_CHARS} 字符的文本，已截断。`)

        const modelStatus = {
          ...SEMANTIC_MODEL_STATUS,
          model: result.model || 'paraphrase-multilingual-MiniLM-L12-v2'
        }

        const data = {
          matrix: Array.isArray(result.matrix) ? result.matrix : [],
          model: result.model || 'paraphrase-multilingual-MiniLM-L12-v2',
          counts: { a: cappedA.texts.length, b: cappedB.texts.length }
        }

        return ok(data, { modelStatus, limitations })
      } catch (error) {
        return unavailable(error)
      }
    }
  })

  registry.register({
    name: 'trend_forecast',
    version: '1.0.0',
    description: '基于 ARIMA / Holt-Winters 对齐时间序列趋势预测。要求 years/counts 对齐、至少 5 个数据点、步长 1-10。',
    inputSchema: {
      type: 'object',
      properties: {
        years: { type: 'array', items: { type: ['integer', 'string'] } },
        counts: { type: 'array', items: { type: 'number' } },
        steps: { type: 'integer', minimum: TREND_STEPS_MIN, maximum: TREND_STEPS_MAX }
      },
      required: ['years', 'counts'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        trend_method: { type: 'string' },
        holt_winters: { type: 'array' },
        arima: { type: 'array' },
        sma: { type: 'array' },
        order: { type: 'array' },
        aic_arima: { type: 'number' },
        aic_holt: { type: 'number' },
        adf_pvalue: { type: 'number' },
        input_count: { type: 'integer' },
        note: { type: 'string' }
      }
    },
    permission: 'analysis.run',
    risk: 'compute',
    execution: COMPUTE_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'research',
    handler: async ({ years, counts, steps }, context) => {
      try {
        if (!Array.isArray(years) || !Array.isArray(counts)) {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'years 与 counts 必须为数组。')
        }
        if (years.length !== counts.length) {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'years 与 counts 长度必须一致。')
        }
        if (years.length < TREND_MIN_POINTS) {
          throw new AgentError(
            AGENT_ERROR_CODES.TOOL_INPUT_INVALID,
            `至少需要 ${TREND_MIN_POINTS} 个数据点，当前为 ${years.length} 个。`
          )
        }

        const safeSteps = Number(steps)
        const finalSteps = Number.isFinite(safeSteps) && Number.isInteger(safeSteps)
          ? safeSteps
          : TREND_STEPS_DEFAULT
        if (!Number.isInteger(finalSteps) || finalSteps < TREND_STEPS_MIN || finalSteps > TREND_STEPS_MAX) {
          throw new AgentError(
            AGENT_ERROR_CODES.TOOL_INPUT_INVALID,
            `steps 必须为 ${TREND_STEPS_MIN}-${TREND_STEPS_MAX} 之间的整数。`
          )
        }

        const result = await deps.runTrendForecast({ years, counts, steps: finalSteps }, context)

        if (isMissingOrError(result)) {
          return unavailable(
            new Error(result?.message || result?.error || '趋势预测服务不可用。'),
            { limitations: ['statsmodels/pandas 依赖缺失或服务异常，趋势预测不可用。'] }
          )
        }

        const isSmaFallback = result.trend_method === 'sma_fallback'
        const limitations = [
          '趋势预测为研究级模型输出，外推结果假设历史模式延续。',
          '化工事故低频高损特性使预测置信区间较宽。'
        ]
        if (result.note) limitations.push(String(result.note))

        const modelStatus = {
          ...TREND_MODEL_STATUS,
          method: result.trend_method || 'arima'
        }

        const data = {
          trend_method: result.trend_method || null,
          holt_winters: Array.isArray(result.holt_winters) ? result.holt_winters : [],
          arima: Array.isArray(result.arima) ? result.arima : [],
          sma: Array.isArray(result.sma) ? result.sma : [],
          order: Array.isArray(result.order) ? result.order : null,
          aic_arima: Number.isFinite(result.aic_arima) ? result.aic_arima : null,
          aic_holt: Number.isFinite(result.aic_holt) ? result.aic_holt : null,
          adf_pvalue: Number.isFinite(result.adf_pvalue) ? result.adf_pvalue : null,
          input_count: Number.isFinite(result.input_count) ? result.input_count : counts.length,
          note: result.note || null
        }

        if (isSmaFallback) {
          limitations.push('样本量低于阈值，已降级为简单移动平均，预测不反映趋势与季节性。')
          return partial(data, { modelStatus, limitations })
        }
        return ok(data, { modelStatus, limitations })
      } catch (error) {
        return unavailable(error)
      }
    }
  })
}
