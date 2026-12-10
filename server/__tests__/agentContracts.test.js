import { describe, expect, it } from 'vitest'
import { AgentError, AGENT_ERROR_CODES } from '../services/agent/errors.js'
import { normalizeToolResult, validateToolDefinition } from '../services/agent/contracts.js'

describe('agent foundation contracts', () => {
  it('accepts a complete tool definition and rejects missing permissions', () => {
    const definition = {
      name: 'accident_get', version: '1.0.0', description: 'Read one accident',
      inputSchema: { type: 'object', properties: { accidentId: { type: 'integer' } }, required: ['accidentId'], additionalProperties: false },
      outputSchema: { type: 'object' }, permission: 'workbench.read', risk: 'read',
      execution: { timeoutMs: 5000, maxOutputBytes: 65536, concurrencyGroup: 'accident-read', parallelizable: true, idempotent: true, maxRetries: 1 },
      confirmation: 'never', egress: 'local-only', availability: 'production', handler: async () => ({})
    }
    expect(validateToolDefinition(definition).name).toBe('accident_get')
    expect(() => validateToolDefinition({ ...definition, permission: '' })).toThrow(AgentError)
  })

  it('normalizes missing optional ToolResult fields', () => {
    expect(normalizeToolResult({ status: 'success', data: { id: 28 } })).toEqual({
      status: 'success', data: { id: 28 }, evidenceRefs: [], limitations: [],
      modelStatus: null, artifacts: [], uiIntents: [], metrics: { elapsedMs: 0 }, error: null,
      confirmation: null
    })
  })

  it('publishes stable error codes', () => {
    expect(AGENT_ERROR_CODES.TOOL_INPUT_INVALID).toBe('AGENT_TOOL_INPUT_INVALID')
  })
})
