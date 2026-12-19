import { COMPUTE_EXECUTION, ok, unavailable, toEvidenceRef } from './toolHelpers.js'
import { normalizeToolResult } from '../contracts.js'
import { AGENT_ERROR_CODES, AgentError } from '../errors.js'

const GNN_MODEL_STATUS = Object.freeze({
  releaseStatus: 'research',
  modelId: 'accimap-gnn',
  modelVersion: '1.0.0'
})

const GNN_LIMIT_MAX = 20
const GNN_LIMIT_DEFAULT = 5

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

function isFallbackResult(result) {
  if (!result) return false
  if (result.status === 'partial') return true
  // 当方法明确标注为 BM25/结构化特征检索时视为降级
  const method = String(result.method || '').toLowerCase()
  if (method.startsWith('bm25') || method.includes('structured') || method === 'bm25+structured') {
    return true
  }
  return false
}

export function registerGnnAgentTools(registry, deps) {
  registry.register({
    name: 'gnn_similar',
    version: '1.0.0',
    description: '检索与指定事故相似的历史案例。仅当本机存在已训练 GNN 模型和源码时才做节点分数推理，否则使用 AcciMap 原因重叠或混合检索。服务端解析事故，LLM 只需传入 accidentId。',
    inputSchema: {
      type: 'object',
      properties: {
        accidentId: { type: 'integer', minimum: 1 },
        limit: { type: 'integer', minimum: 1, maximum: GNN_LIMIT_MAX }
      },
      required: ['accidentId'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        accidentId: { type: 'integer' },
        items: { type: 'array' },
        method: { type: 'string' },
        modelId: { type: 'string' },
        weights: { type: 'object' }
      }
    },
    permission: 'workbench.read',
    risk: 'compute',
    execution: COMPUTE_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'research',
    handler: async ({ accidentId, limit }, context) => {
      try {
        if (!Number.isInteger(accidentId) || accidentId <= 0) {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'accidentId 必须为正整数。')
        }

        // 服务端解析事故：LLM 仅传入 accidentId，不接受任意事故对象
        const resolved = await deps.resolveAccidentReference(context, { accidentId })
        const accident = resolved?.accident
        if (!accident) {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, `事故 ${accidentId} 不存在。`)
        }

        const safeLimit = Math.min(Math.max(Number(limit) || GNN_LIMIT_DEFAULT, 1), GNN_LIMIT_MAX)

        const result = await deps.runGnnSimilarSearch(
          { accidentId, accident, limit: safeLimit },
          context
        )

        if (isMissingOrError(result)) {
          return unavailable(new Error(result?.error || result?.message || 'GNN 相似检索服务不可用。'), {
            limitations: ['GNN 模型依赖缺失或服务异常，相似检索不可用。']
          })
        }

        const fallback = isFallbackResult(result)
        const items = (Array.isArray(result.items) ? result.items : []).map((item) => ({
          accidentId: Number(item.accidentId),
          score: Number(item.score) || 0,
          事故名称: item.事故名称 || ''
        }))
        const evidenceRefs = items.flatMap((item) =>
          item.事故名称 ? [toEvidenceRef(item.accidentId, '事故名称')] : []
        )

        const limitations = [
          '当前相似检索不是已部署的 GNN 推理，排名分数仅供探索性参考，不等于因果相似性。',
          ...(Array.isArray(result.limitations) ? result.limitations : [])
        ]
        if (fallback) {
          limitations.push('已使用混合检索或结构化特征检索，结果不反映图神经网络相似性。')
        }

        const modelStatus = {
          ...GNN_MODEL_STATUS,
          method: result.method || 'hybrid-retrieval',
          modelId: result.modelId || GNN_MODEL_STATUS.modelId
        }

        const data = {
          accidentId,
          items,
          method: result.method || null,
          modelId: result.modelId || GNN_MODEL_STATUS.modelId,
          weights: result.weights || null
        }

        if (fallback) {
          return partial(data, { modelStatus, limitations, evidenceRefs })
        }
        return ok(data, { modelStatus, limitations, evidenceRefs })
      } catch (error) {
        return unavailable(error)
      }
    }
  })
}
