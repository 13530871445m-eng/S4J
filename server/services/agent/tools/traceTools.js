import { COMPUTE_EXECUTION, READ_EXECUTION, ok, unavailable, toEvidenceRef } from './toolHelpers.js'
import { AGENT_ERROR_CODES, AgentError } from '../errors.js'

const TRACE_LIMIT_MAX = 20

export function registerTraceTools(registry, deps) {
  registry.register({
    name: 'trace_full',
    version: '1.0.0',
    description: '运行完整 AcciMap 溯源（含 BN 推理与反事实），返回分层结果。',
    inputSchema: {
      type: 'object',
      properties: {
        accidentId: { type: 'integer', minimum: 1 },
        fields: { type: 'array', items: { type: 'string' } }
      },
      required: ['accidentId'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        accidentId: { type: 'integer' },
        layers: { type: 'array' },
        evidence: { type: 'array' }
      }
    },
    permission: 'workbench.read',
    risk: 'compute',
    execution: COMPUTE_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async ({ accidentId, fields }, context) => {
      try {
        if (!Number.isInteger(accidentId) || accidentId <= 0) {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'accidentId 必须是正整数。')
        }
        const trace = await deps.buildFullTrace({ accidentId, fields }, context)
        const layers = trace?.layers || []
        const evidence = trace?.evidence || []
        const evidenceRefs = [
          toEvidenceRef(accidentId, '直接原因'),
          toEvidenceRef(accidentId, '事故名称'),
          ...(layers || []).map((_, idx) => `trace:${accidentId}:layer:${idx}`)
        ]
        return ok({
          accidentId,
          layers,
          evidence
        }, {
          evidenceRefs,
          modelStatus: 'research',
          limitations: ['bn-research']
        })
      } catch (error) {
        return unavailable(error)
      }
    }
  })

  registry.register({
    name: 'trace_reverse',
    version: '1.0.0',
    description: '从结果反推事故原因链。',
    inputSchema: {
      type: 'object',
      properties: {
        accidentId: { type: 'integer', minimum: 1 },
        targetLayer: { type: 'string' }
      },
      required: ['accidentId'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        accidentId: { type: 'integer' },
        layers: { type: 'array' },
        evidence: { type: 'array' }
      }
    },
    permission: 'workbench.read',
    risk: 'compute',
    execution: COMPUTE_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async ({ accidentId, targetLayer }, context) => {
      try {
        if (!Number.isInteger(accidentId) || accidentId <= 0) {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'accidentId 必须是正整数。')
        }
        const trace = await deps.buildReverseTrace({ accidentId, targetLayer }, context)
        const evidenceRefs = [
          toEvidenceRef(accidentId, '直接原因'),
          toEvidenceRef(accidentId, '事故名称')
        ]
        return ok({
          accidentId,
          layers: trace?.layers || [],
          evidence: trace?.evidence || []
        }, { evidenceRefs, modelStatus: 'research', limitations: ['bn-research'] })
      } catch (error) {
        return unavailable(error)
      }
    }
  })

  registry.register({
    name: 'retrieve_similar_cases',
    version: '1.0.0',
    description: '检索与指定事故相似的历史案例。',
    inputSchema: {
      type: 'object',
      properties: {
        accidentId: { type: 'integer', minimum: 1 },
        limit: { type: 'integer', minimum: 1, maximum: TRACE_LIMIT_MAX }
      },
      required: ['accidentId'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              accidentId: { type: 'integer' },
              score: { type: 'number' },
              事故名称: { type: 'string' }
            }
          }
        },
        summary: { type: 'string' }
      }
    },
    permission: 'workbench.read',
    risk: 'read',
    execution: READ_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async ({ accidentId, limit }, context) => {
      try {
        if (!Number.isInteger(accidentId) || accidentId <= 0) {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'accidentId 必须是正整数。')
        }
        const safeLimit = Math.min(Math.max(Number(limit) || 5, 1), TRACE_LIMIT_MAX)
        const result = await deps.retrieveSimilarCases({ accidentId, limit: safeLimit }, context)
        const items = (result?.items || []).map((item) => ({
          accidentId: Number(item.accidentId),
          score: Number(item.score) || 0,
          事故名称: item['事故名称'] || ''
        }))
        const evidenceRefs = items.flatMap((item) =>
          item['事故名称']
            ? [toEvidenceRef(item.accidentId, '事故名称')]
            : []
        )
        return ok({
          items,
          summary: result?.summary || `检索到 ${items.length} 条相似案例`
        }, { evidenceRefs, modelStatus: 'research', limitations: ['similarity-research'] })
      } catch (error) {
        return unavailable(error)
      }
    }
  })
}
