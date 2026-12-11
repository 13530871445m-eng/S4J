/**
 * BN 研究 Agent 工具（Phase 3 Task 5）。
 *
 * 关键约束：
 *   - 工具入参只引用 modelHandle，绝不接受序列化的 pgmpy 模型对象。
 *   - 工具返回的 ToolResult.data 永远不含原始模型（cpds 等）。
 *   - 所有工具标记为 compute 风险、research 可用性、maxRetries:0。
 *   - 查询/证据变量必须出现在已构建模型的元数据中。
 *   - Python 服务不可用时返回 unavailable，不抛错。
 */

import { COMPUTE_EXECUTION, ok, unavailable } from './toolHelpers.js'

const BN_RESEARCH_EXECUTION = Object.freeze({
  ...COMPUTE_EXECUTION,
  maxRetries: 0
})

const BN_RESEARCH_MODEL_STATUS = Object.freeze({
  releaseStatus: 'research',
  kind: 'bayesian-network'
})

const BN_DEFAULT_LIMITATIONS = Object.freeze([
  'BN 模型为研究级实现，结果仅用于研究探索，不可作为生产决策依据。',
  '目标节点 accident 在现有样本中恒为 1，条件概率由先验伪计数决定，不能解释为事故发生概率。',
  '样本量较小时结构学习退化为专家先验，置信度有限。',
  '推理结果对证据敏感，使用前请核对模型元数据中的变量名。'
])

const BN_INFERENCE_SCRIPT = 'bn_service.py'
const BN_INFERENCE_TIMEOUT_MS = 60000

function toUnavailable(error, extraLimitations = []) {
  const limitations = [...BN_DEFAULT_LIMITATIONS]
  if (error?.message) limitations.push(String(error.message))
  limitations.push(...extraLimitations)
  return unavailable(error, { limitations })
}

function assertStringArray(value) {
  if (!Array.isArray(value)) return null
  return value.every((item) => typeof item === 'string') ? value : null
}

function assertStringRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  for (const key of Object.keys(value)) {
    if (typeof key !== 'string') return null
  }
  return value
}

function validateVariableNames(names, allowed) {
  if (!names || !Array.isArray(names) || names.length === 0) return null
  const allowedSet = new Set(allowed)
  const safe = []
  for (const name of names) {
    if (typeof name !== 'string') return null
    if (!allowedSet.has(name)) return null
    safe.push(name)
  }
  return safe
}

function validateEvidence(evidence, allowed) {
  if (!evidence) return {}
  if (typeof evidence !== 'object' || Array.isArray(evidence)) return null
  const allowedSet = new Set(allowed)
  const safe = {}
  for (const [key, value] of Object.entries(evidence)) {
    if (typeof key !== 'string') return null
    if (!allowedSet.has(key)) return null
    safe[key] = value
  }
  return safe
}

function buildResearchModelStatus(metadata) {
  const limitations = [...BN_DEFAULT_LIMITATIONS]
  if (Array.isArray(metadata?.limitations)) {
    limitations.push(...metadata.limitations.map(String))
  }
  if (metadata?.method && metadata.method !== 'data-driven') {
    limitations.push(`结构来源为 ${metadata.method}，非数据驱动，因果解释能力受限。`)
  }
  if (metadata && typeof metadata.sampleSize === 'number' && metadata.sampleSize < 200) {
    limitations.push(`样本量 ${metadata.sampleSize} 偏小，结果仅供研究参考。`)
  }
  return { modelStatus: { ...BN_RESEARCH_MODEL_STATUS }, limitations }
}

export function registerBnAgentTools(registry, deps) {
  const repository = deps?.bnModelRepository
  if (!repository || typeof repository.resolve !== 'function' || typeof repository.getMetadata !== 'function') {
    return
  }

  const runPython = typeof deps.runPythonService === 'function'
    ? deps.runPythonService
    : (scriptName, payload) => repository._runPythonService?.(scriptName, payload)

  function resolveModelOrUnavailable(modelHandle, extraLimitations = []) {
    const metadata = repository.getMetadata(modelHandle)
    if (!metadata) {
      const error = new Error('BN 模型句柄无效或已过期，请重新调用 bn_build 构建模型。')
      error.code = 'AGENT_TOOL_UNAVAILABLE'
      return { error: toUnavailable(error, extraLimitations) }
    }
    const resolved = repository.resolve(modelHandle)
    if (!resolved) {
      const error = new Error('BN 模型句柄已失效，请重新构建模型。')
      error.code = 'AGENT_TOOL_UNAVAILABLE'
      return { error: toUnavailable(error, extraLimitations) }
    }
    return { model: resolved.model, metadata }
  }

  registry.register({
    name: 'bn_inference',
    version: '1.0.0',
    description: '在已构建的 BN 研究模型上执行后验推理。modelHandle 由服务端 build 流程返回，不接受原始模型对象。',
    inputSchema: {
      type: 'object',
      properties: {
        modelHandle: { type: 'string', minLength: 1 },
        evidence: { type: 'object', additionalProperties: { type: ['integer', 'number', 'string', 'boolean'] } },
        queryVars: { type: 'array', items: { type: 'string' }, minItems: 1 }
      },
      required: ['modelHandle', 'queryVars'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        posteriors: { type: 'object' },
        modelMetadata: { type: 'object' }
      }
    },
    permission: 'workbench.read',
    risk: 'compute',
    execution: BN_RESEARCH_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'research',
    handler: async ({ modelHandle, evidence, queryVars }, context) => {
      try {
        const resolved = resolveModelOrUnavailable(modelHandle)
        if (resolved.error) return resolved.error
        const { model, metadata } = resolved

        const safeQuery = validateVariableNames(queryVars, metadata.variables)
        if (!safeQuery) {
          return toUnavailable(new Error('queryVars 必须为模型元数据中存在的非空变量名列表。'))
        }
        const safeEvidence = validateEvidence(evidence, metadata.variables)
        if (safeEvidence === null) {
          return toUnavailable(new Error('evidence 中的变量名必须在模型元数据中存在。'))
        }

        const payload = {
          cmd: 'inference',
          model,
          evidence: safeEvidence,
          query_vars: safeQuery
        }
        const result = await runPython(BN_INFERENCE_SCRIPT, payload, BN_INFERENCE_TIMEOUT_MS)
        const { modelStatus, limitations } = buildResearchModelStatus(metadata)
        return ok({
          posteriors: result?.posteriors || {},
          modelMetadata: {
            method: metadata.method,
            structureSource: metadata.structureSource,
            sampleSize: metadata.sampleSize,
            variables: metadata.variables
          }
        }, { modelStatus, limitations })
      } catch (error) {
        return toUnavailable(error)
      }
    }
  })

  registry.register({
    name: 'bn_intervention',
    version: '1.0.0',
    description: '在 BN 研究模型上执行 do-干预推理，必须提供显式 action 描述干预变量与取值。',
    inputSchema: {
      type: 'object',
      properties: {
        modelHandle: { type: 'string', minLength: 1 },
        evidence: { type: 'object', additionalProperties: { type: ['integer', 'number', 'string', 'boolean'] } },
        action: {
          type: 'object',
          properties: {
            variable: { type: 'string', minLength: 1 },
            value: { type: ['integer', 'number', 'string', 'boolean'] }
          },
          required: ['variable', 'value'],
          additionalProperties: false
        },
        queryVars: { type: 'array', items: { type: 'string' }, minItems: 1 }
      },
      required: ['modelHandle', 'action', 'queryVars'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        posteriors: { type: 'object' },
        action: { type: 'object' },
        modelMetadata: { type: 'object' }
      }
    },
    permission: 'workbench.read',
    risk: 'compute',
    execution: BN_RESEARCH_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'research',
    handler: async ({ modelHandle, evidence, action, queryVars }, context) => {
      try {
        if (!action || typeof action !== 'object' || !action.variable) {
          return toUnavailable(new Error('bn_intervention 必须提供显式 action，包含 variable 与 value。'))
        }
        const resolved = resolveModelOrUnavailable(modelHandle)
        if (resolved.error) return resolved.error
        const { model, metadata } = resolved

        const allowedVars = metadata.variables
        if (!allowedVars.includes(action.variable)) {
          return toUnavailable(new Error('action.variable 必须在模型元数据变量中存在。'))
        }
        const safeQuery = validateVariableNames(queryVars, allowedVars)
        if (!safeQuery) {
          return toUnavailable(new Error('queryVars 必须为模型元数据中存在的非空变量名列表。'))
        }
        const safeEvidence = validateEvidence(evidence, allowedVars)
        if (safeEvidence === null) {
          return toUnavailable(new Error('evidence 中的变量名必须在模型元数据中存在。'))
        }

        const payload = {
          cmd: 'intervention',
          model,
          evidence: safeEvidence,
          action,
          query_vars: safeQuery
        }
        const result = await runPython(BN_INFERENCE_SCRIPT, payload, BN_INFERENCE_TIMEOUT_MS)
        const { modelStatus, limitations } = buildResearchModelStatus(metadata)
        return ok({
          posteriors: result?.posteriors || {},
          action,
          modelMetadata: {
            method: metadata.method,
            structureSource: metadata.structureSource,
            sampleSize: metadata.sampleSize,
            variables: metadata.variables
          }
        }, { modelStatus, limitations })
      } catch (error) {
        return toUnavailable(error)
      }
    }
  })

  registry.register({
    name: 'bn_mpe',
    version: '1.0.0',
    description: '在 BN 研究模型上求解给定证据下的最可能解释（MPE）。queryVars 不能为空。',
    inputSchema: {
      type: 'object',
      properties: {
        modelHandle: { type: 'string', minLength: 1 },
        evidence: { type: 'object', additionalProperties: { type: ['integer', 'number', 'string', 'boolean'] } },
        queryVars: { type: 'array', items: { type: 'string' }, minItems: 1 }
      },
      required: ['modelHandle', 'queryVars'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        mpe: { type: 'object' },
        modelMetadata: { type: 'object' }
      }
    },
    permission: 'workbench.read',
    risk: 'compute',
    execution: BN_RESEARCH_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'research',
    handler: async ({ modelHandle, evidence, queryVars }, context) => {
      try {
        const resolved = resolveModelOrUnavailable(modelHandle)
        if (resolved.error) return resolved.error
        const { model, metadata } = resolved

        const safeQuery = validateVariableNames(queryVars, metadata.variables)
        if (!safeQuery || safeQuery.length === 0) {
          return toUnavailable(new Error('bn_mpe 要求非空的 queryVars 列表。'))
        }
        const safeEvidence = validateEvidence(evidence, metadata.variables)
        if (safeEvidence === null) {
          return toUnavailable(new Error('evidence 中的变量名必须在模型元数据中存在。'))
        }

        const payload = {
          cmd: 'mpe',
          model,
          evidence: safeEvidence,
          variables: safeQuery
        }
        const result = await runPython(BN_INFERENCE_SCRIPT, payload, BN_INFERENCE_TIMEOUT_MS)
        const { modelStatus, limitations } = buildResearchModelStatus(metadata)
        return ok({
          mpe: result?.mpe || {},
          modelMetadata: {
            method: metadata.method,
            structureSource: metadata.structureSource,
            sampleSize: metadata.sampleSize,
            variables: metadata.variables
          }
        }, { modelStatus, limitations })
      } catch (error) {
        return toUnavailable(error)
      }
    }
  })
}
