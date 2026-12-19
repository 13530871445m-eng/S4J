import { ok, unavailable, toEvidenceRef } from './toolHelpers.js'
import { AgentError, AGENT_ERROR_CODES } from '../errors.js'

export const WRITE_EXECUTION = Object.freeze({
  timeoutMs: 120000,
  maxOutputBytes: 65536,
  concurrencyGroup: 'agent-write',
  parallelizable: false,
  idempotent: true,
  maxRetries: 0
})

function summarizeArgs(args = {}) {
  const seen = []
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null) continue
    const text = typeof value === 'object' ? JSON.stringify(value).slice(0, 80) : String(value).slice(0, 80)
    seen.push(`${key}=${text}`)
  }
  return seen.join(' / ')
}

/**
 * 受控写操作工具（Phase 4）：仅在一次性确认后由执行器放行。
 * 所有结果携带 artifact 与已登记的 uiIntent，供前端白名单渲染。
 */
export function registerWriteTools(registry, deps) {
  registry.register({
    name: 'workbench_dispatch',
    version: '1.0.0',
    description: '将工作台写操作分发到指定领域（保存事故/风险点/分析记录）。需人工确认。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['save_accident', 'save_risk_point', 'save_analysis'] },
        target: { type: 'string', minLength: 1 },
        payload: { type: 'object' }
      },
      required: ['action', 'target', 'payload'],
      additionalProperties: false
    },
    outputSchema: { type: 'object', properties: { dispatched: { type: 'boolean' }, target: { type: 'string' } } },
    permission: 'data.edit',
    risk: 'write',
    execution: WRITE_EXECUTION,
    confirmation: 'always',
    egress: 'local-only',
    availability: 'production',
    handler: async ({ action, target, payload }, context) => {
      try {
        if (!deps.dispatchWorkbench || typeof deps.dispatchWorkbench !== 'function') {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_UNAVAILABLE, '工作台写操作分发服务不可用。')
        }
        const result = await deps.dispatchWorkbench({ action, target, payload }, context)
        return ok({
          dispatched: true,
          target,
          action,
          result
        }, {
          artifacts: [{
            kind: 'ui-payload',
            mimeType: 'application/json',
            data: JSON.stringify({ action, target, payload }),
            metadata: { intent: 'workbench.dispatch', target }
          }],
          uiIntents: ['workbench.dispatch']
        })
      } catch (error) {
        return unavailable(error)
      }
    }
  })

  registry.register({
    name: 'report_generate',
    version: '1.0.0',
    description: '为指定事故生成六段式调查分析报告（DOCX）。PDF 尚未启用。需人工确认。',
    inputSchema: {
      type: 'object',
      properties: {
        accidentId: { type: 'integer', minimum: 1 },
        format: { type: 'string', enum: ['docx', 'pdf'] }
      },
      required: ['accidentId'],
      additionalProperties: false
    },
    outputSchema: { type: 'object', properties: { artifactId: { type: 'string' }, format: { type: 'string' } } },
    permission: 'report.export',
    risk: 'write',
    execution: WRITE_EXECUTION,
    confirmation: 'always',
    egress: 'local-only',
    availability: 'production',
    handler: async ({ accidentId, format = 'docx' }, context) => {
      try {
        if (!deps.generateReport || typeof deps.generateReport !== 'function') {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_UNAVAILABLE, '报告生成服务不可用。')
        }
        const accident = (await deps.resolveAccidentReference(context, { accidentId }))?.accident
        if (!accident) throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, `事故 ${accidentId} 不存在。`)
        const buffer = await deps.generateReport({ accidentId, accident, format }, context)
        return ok({
          format,
          accidentId,
          size: Buffer.isBuffer(buffer) ? buffer.length : 0
        }, {
          evidenceRefs: [toEvidenceRef(accidentId, '事故名称')],
          artifacts: [{
            kind: 'report',
            mimeType: format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            data: buffer,
            metadata: { intent: 'artifact.report', accidentId, format }
          }],
          uiIntents: ['artifact.report']
        })
      } catch (error) {
        return unavailable(error)
      }
    }
  })

  registry.register({
    name: 'special_gas_action',
    version: '1.0.0',
    description: '记录特殊气体应急建议（隔离/放空/紧急切断），不连接现场控制系统。高影响，需人工确认。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['isolate', 'vent', 'emergency_shutdown'] },
        scenarioId: { type: 'integer', minimum: 1 },
        payload: { type: 'object' }
      },
      required: ['action', 'scenarioId'],
      additionalProperties: false
    },
    outputSchema: { type: 'object', properties: { executed: { type: 'boolean' }, action: { type: 'string' } } },
    permission: 'special_gas.operate',
    risk: 'critical',
    execution: WRITE_EXECUTION,
    confirmation: 'always',
    egress: 'local-only',
    availability: 'production',
    handler: async ({ action, scenarioId, payload = {} }, context) => {
      try {
        if (!deps.specialGasAction || typeof deps.specialGasAction !== 'function') {
          throw new AgentError(AGENT_ERROR_CODES.TOOL_UNAVAILABLE, '特殊气体操作服务不可用。')
        }
        const result = await deps.specialGasAction({ action, scenarioId, payload }, context)
        return ok({
          executed: true,
          action,
          scenarioId,
          result
        }, {
          artifacts: [{
            kind: 'ui-payload',
            mimeType: 'application/json',
            data: JSON.stringify({ action, scenarioId, payload }),
            metadata: { intent: 'special_gas.action', scenarioId, action }
          }],
          uiIntents: ['special_gas.action']
        })
      } catch (error) {
        return unavailable(error)
      }
    }
  })
}

export { summarizeArgs }