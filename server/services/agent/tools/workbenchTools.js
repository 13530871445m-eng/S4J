import { COMPUTE_EXECUTION, READ_EXECUTION, ok, unavailable, toEvidenceRef } from './toolHelpers.js'
import { AGENT_ERROR_CODES, AgentError } from '../errors.js'

export function registerWorkbenchTools(registry, deps) {
  registry.register({
    name: 'workbench_overview',
    version: '1.0.0',
    description: '返回工作台事故库统计概览。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    outputSchema: {
      type: 'object',
      properties: {
        totalAccidents: { type: 'integer' },
        accidentTypes: { type: 'array', items: { type: 'string' } }
      }
    },
    permission: 'workbench.read',
    risk: 'read',
    execution: READ_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async (_input, context) => {
      try {
        const accidents = deps.getAllAccidents(context) || []
        const typeSet = new Set()
        for (const accident of accidents) {
          const type = accident?.['事故类型']
          if (type) typeSet.add(String(type))
        }
        return ok({
          totalAccidents: accidents.length,
          accidentTypes: Array.from(typeSet)
        })
      } catch (error) {
        return unavailable(error)
      }
    }
  })

  registry.register({
    name: 'workbench_analyze',
    version: '1.0.0',
    description: '调用工作台事故分析（基础或深度验证），返回分析摘要。',
    inputSchema: {
      type: 'object',
      properties: {
        accidentId: { type: 'integer', minimum: 1 },
        depth: { type: 'string', enum: ['base', 'deep'] }
      },
      required: ['accidentId'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        accidentId: { type: 'integer' },
        depth: { type: 'string' },
        summary: {}
      }
    },
    permission: 'workbench.read',
    risk: 'compute',
    execution: COMPUTE_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async ({ accidentId, depth }, context) => {
      try {
        if (!Number.isInteger(accidentId) || accidentId <= 0) {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'accidentId 必须是正整数。')
        }
        const resolved = await deps.resolveAccidentReference(context, { accidentId })
        const accident = resolved?.accident
        if (!accident) {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, `事故 ${accidentId} 不存在。`)
        }
        const useDeep = depth === 'deep'
        const bundle = useDeep
          ? await deps.buildDeepVerifiedBundle({ accidentId, accident }, context)
          : await deps.buildBaseBundle({ accidentId, accident }, context)
        const evidenceRefs = [toEvidenceRef(accidentId, '事故名称'), toEvidenceRef(accidentId, '直接原因')]
        return ok({
          accidentId,
          depth: useDeep ? 'deep' : 'base',
          summary: bundle?.summary ?? null,
          bundle
        }, { evidenceRefs, modelStatus: useDeep ? 'research' : 'qualified' })
      } catch (error) {
        return unavailable(error)
      }
    }
  })

  registry.register({
    name: 'workbench_analysis_status',
    version: '1.0.0',
    description: '查询工作台分析作业状态。',
    inputSchema: {
      type: 'object',
      properties: { jobId: { type: 'string' } },
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string' },
        status: { type: 'string' }
      }
    },
    permission: 'workbench.read',
    risk: 'read',
    execution: READ_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async ({ jobId }, context) => {
      try {
        const lookup = deps.getAnalysisJobStatus
        if (typeof lookup !== 'function') {
          return ok({ jobId: jobId || null, status: 'idle' })
        }
        const status = await lookup({ jobId }, context)
        return ok({ jobId, status: status?.status || 'unknown' })
      } catch (error) {
        return unavailable(error)
      }
    }
  })
}
