import { COMPUTE_EXECUTION, ok, unavailable } from './toolHelpers.js'
import { normalizeToolResult } from '../contracts.js'
import { AGENT_ERROR_CODES, AgentError } from '../errors.js'

const CAUSAL_CF_MODEL_STATUS = Object.freeze({
  releaseStatus: 'research',
  modelId: 'scm-counterfactual',
  modelVersion: '1.0.0'
})

const SCM_STRUCTURE_MODEL_STATUS = Object.freeze({
  releaseStatus: 'research',
  modelId: 'scm-structural-learning',
  modelVersion: '1.0.0'
})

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

export function registerCausalAgentTools(registry, deps) {
  registry.register({
    name: 'causal_counterfactual',
    version: '1.0.0',
    description: '基于结构因果模型（SCM）执行反事实推理：在事实场景上施加显式干预，查询结果变量分布。',
    inputSchema: {
      type: 'object',
      properties: {
        factualScenario: { type: 'string', minLength: 1 },
        intervention: {
          type: 'object',
          properties: {
            variable: { type: 'string', minLength: 1 },
            value: { type: 'number' },
            observedValue: { type: 'number' }
          },
          required: ['variable', 'value'],
          additionalProperties: false
        },
        outcomeQuery: { type: 'string', minLength: 1 },
        assumptions: { type: 'array', items: { type: 'string' } },
        evidence: { type: 'object', additionalProperties: { type: 'number' } }
      },
      required: ['factualScenario', 'intervention', 'outcomeQuery'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        method: { type: 'string' },
        citation: { type: 'string' },
        baseline: { type: 'object' },
        intervened: { type: 'object' },
        baseline_risk: { type: 'number' },
        intervened_risk: { type: 'number' },
        reduction_pct: { type: 'number' },
        source: { type: 'string' },
        outcome: { type: 'string' },
        variable: { type: 'string' },
        assumptions: { type: 'array' }
      }
    },
    permission: 'analysis.run',
    risk: 'compute',
    execution: COMPUTE_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'research',
    handler: async ({ factualScenario, intervention, outcomeQuery, assumptions, evidence }, context) => {
      try {
        if (!factualScenario || typeof factualScenario !== 'string') {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'factualScenario 必须为非空字符串。')
        }
        if (!intervention || typeof intervention.variable !== 'string' || !intervention.variable.trim()) {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'intervention.variable 必须为非空字符串。')
        }
        if (typeof intervention.value !== 'number' || !Number.isFinite(intervention.value)) {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'intervention.value 必须为有限数。')
        }
        if (!outcomeQuery || typeof outcomeQuery !== 'string') {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'outcomeQuery 必须为非空字符串。')
        }

        const result = await deps.runCausalCounterfactual(
          {
            factualScenario,
            intervention,
            outcomeQuery,
            assumptions: Array.isArray(assumptions) ? assumptions : [],
            evidence: evidence || {}
          },
          context
        )

        if (isMissingOrError(result)) {
          return unavailable(new Error(result?.error || result?.message || '因果反事实服务不可用。'), {
            limitations: ['pgmpy 依赖缺失或服务异常，SCM 反事实推理不可用。']
          })
        }

        const isHeuristic = result.source === 'heuristic-fallback'
        const isPartialScm = result.source === 'scm-partial' || result.status === 'degraded'
        const limitations = [
          'SCM 反事实为研究级模型输出，结果仅用于探索性分析，不可作为独立决策依据。',
          '对外结果是截断因子化 do 干预（Pearl 2009 Ch.3），不是完整的 Balke-Pearl Twin Network。',
          '反事实结果依赖因果图结构与无混淆假设，假设不成立时结论可能失效。',
          ...(Array.isArray(result.limitations) ? result.limitations : [])
        ]
        if (isHeuristic) {
          limitations.push('pgmpy 不可用，已降级为启发式链式结构近似，结论仅为方向性参考。')
        } else if (isPartialScm) {
          limitations.push('部分因果查询失败，结果未按完整概率质量归一，不能当作完整 SCM。')
        }

        const modelStatus = {
          ...CAUSAL_CF_MODEL_STATUS,
          method: result.method || 'truncated-factorization',
          citation: typeof result.citation === 'string' ? result.citation : ''
        }

        const data = {
          method: result.method || null,
          citation: result.citation || null,
          baseline: result.baseline || result.baseline_posteriors || null,
          intervened: result.intervened || result.posteriors || null,
          baseline_risk: Number.isFinite(result.baseline_risk) ? result.baseline_risk : null,
          intervened_risk: Number.isFinite(result.intervened_risk) ? result.intervened_risk : null,
          reduction_pct: Number.isFinite(result.reduction_pct) ? result.reduction_pct : null,
          source: result.source || null,
          outcome: result.outcome || outcomeQuery,
          variable: result.variable || intervention.variable,
          assumptions: Array.isArray(assumptions) ? assumptions : []
        }

        if (isHeuristic || isPartialScm) {
          return partial(data, { modelStatus, limitations })
        }
        return ok(data, { modelStatus, limitations })
      } catch (error) {
        return unavailable(error)
      }
    }
  })

  registry.register({
    name: 'causal_structural_learning',
    version: '1.0.0',
    description: '从样本数据中学习因果 DAG 结构（PC ∩ GES 集成），返回节点与边集及方法学引用。',
    inputSchema: {
      type: 'object',
      properties: {
        sampleSize: { type: 'integer', minimum: 1 },
        method: {
          type: 'string',
          enum: ['pc_ges_intersection', 'pc', 'ges', 'support_no_contradict', 'union']
        },
        accidents: { type: 'array' }
      },
      required: ['sampleSize', 'method'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        nodes: { type: 'array' },
        edges: { type: 'array' },
        method: { type: 'string' },
        citation: {},
        structure_source: { type: 'string' },
        sample_size: { type: 'integer' }
      }
    },
    permission: 'analysis.run',
    risk: 'compute',
    execution: COMPUTE_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'research',
    handler: async ({ sampleSize, method, accidents }, context) => {
      try {
        if (!Number.isInteger(sampleSize) || sampleSize <= 0) {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'sampleSize 必须为正整数。')
        }
        if (!method || typeof method !== 'string') {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'method 必须为非空字符串。')
        }

        const result = await deps.runCausalStructuralLearning(
          { sampleSize, method, accidents: Array.isArray(accidents) ? accidents : [] },
          context
        )

        if (isMissingOrError(result)) {
          return unavailable(new Error(result?.error || result?.message || '因果结构学习服务不可用。'), {
            limitations: ['causal-learn 依赖缺失或服务异常，结构学习不可用。']
          })
        }

        const isExpertPrior = result.structure_source === 'expert-prior' || result.source === 'heuristic-fallback'
        const limitations = [
          '因果结构学习为研究级输出，DAG 方向可能不确定（马尔可夫等价类）。',
          '未观测的混杂因素可能导致虚假因果边。',
          ...(Array.isArray(result.limitations) ? result.limitations : [])
        ]
        if (isExpertPrior) {
          limitations.push('样本量不足或 causal-learn 不可用，已降级为专家先验链式结构，未经数据验证。')
        }

        const modelStatus = {
          ...SCM_STRUCTURE_MODEL_STATUS,
          method: result.method || 'pc-ges',
          citation: result.citation || null
        }

        const data = {
          nodes: Array.isArray(result.nodes) ? result.nodes : [],
          edges: Array.isArray(result.edges) ? result.edges : [],
          method: result.method || null,
          citation: result.citation || null,
          structure_source: result.structure_source || null,
          sample_size: Number.isFinite(result.sample_size) ? result.sample_size : sampleSize
        }

        if (isExpertPrior) {
          return partial(data, { modelStatus, limitations })
        }
        return ok(data, { modelStatus, limitations })
      } catch (error) {
        return unavailable(error)
      }
    }
  })
}
