import { describe, expect, it } from 'vitest'
import { AgentError, AGENT_ERROR_CODES } from '../services/agent/errors.js'
import { createToolRegistry } from '../services/agent/toolRegistry.js'
import { createAgentPolicyEngine } from '../services/agent/policyEngine.js'

function makeTool({
  name = 'accident_get',
  permission = 'workbench.read',
  risk = 'read',
  confirmation = 'never',
  availability = 'production',
  egress = 'local-only',
  handler = async () => ({ status: 'success', data: {} })
} = {}) {
  return {
    name,
    version: '1.0.0',
    description: `${name} tool`,
    inputSchema: { type: 'object', additionalProperties: true },
    outputSchema: { type: 'object' },
    permission,
    risk,
    execution: {
      timeoutMs: 5000,
      maxOutputBytes: 65536,
      concurrencyGroup: 'test',
      parallelizable: true,
      idempotent: true,
      maxRetries: 1
    },
    confirmation,
    egress,
    availability,
    handler
  }
}

function makeUser(id, permissions) {
  return { id, permissions, role: 'analyst' }
}

describe('tool registry', () => {
  it('registers a validated tool and rejects duplicates and unknown names', () => {
    const registry = createToolRegistry()
    registry.register(makeTool({ name: 'accident_get' }))
    expect(() => registry.register(makeTool({ name: 'accident_get' }))).toThrow(AgentError)
    expect(() => registry.register(makeTool({ name: 'ACCIDENT_GET' }))).toThrow(AgentError)
    expect(registry.get('accident_get').name).toBe('accident_get')
    expect(registry.get('missing')).toBeNull()
  })

  it('lists tools filtered by availability without leaking handlers', () => {
    const registry = createToolRegistry()
    registry.register(makeTool({ name: 'accident_get', availability: 'production' }))
    registry.register(makeTool({ name: 'bn_inference', availability: 'research' }))
    registry.register(makeTool({ name: 'disabled_tool', availability: 'disabled' }))

    const production = registry.list({ availability: 'production' })
    expect(production.map((t) => t.name)).toEqual(['accident_get'])
    const all = registry.list()
    expect(all.map((t) => t.name).sort()).toEqual(['accident_get', 'bn_inference', 'disabled_tool'])
    for (const tool of all) {
      expect('handler' in tool).toBe(false)
      expect('handler' in tool.execution).toBe(false)
    }
  })

  it('returns serializable schemas for a tool subset', () => {
    const registry = createToolRegistry()
    registry.register(makeTool({ name: 'accident_get' }))
    registry.register(makeTool({ name: 'workbench_overview' }))
    const schemas = registry.schemasFor(['accident_get', 'workbench_overview'])
    expect(schemas).toHaveLength(2)
    expect(schemas[0]).toMatchObject({ name: 'accident_get', version: '1.0.0' })
    expect(schemas[0].inputSchema).toEqual({ type: 'object', additionalProperties: true })
    expect(schemas[0].outputSchema).toEqual({ type: 'object' })
    expect('handler' in schemas[0]).toBe(false)
  })
})

describe('agent policy engine', () => {
  it('auto-approves read tools for users with agent.use and the domain permission', () => {
    const registry = createToolRegistry()
    registry.register(makeTool({ name: 'accident_get' }))
    const policy = createAgentPolicyEngine({ hasPermission: (user, key) => user.permissions.includes(key), registry })
    const analyst = makeUser('analyst-1', ['agent.use', 'workbench.read'])
    const decision = policy.authorize({ user: analyst, toolName: 'accident_get', allowedTools: ['accident_get'] })
    expect(decision).toMatchObject({ allowed: true, requiresConfirmation: false, reason: null })
    expect(decision.tool.name).toBe('accident_get')
  })

  it('rejects when the user lacks agent.use', () => {
    const registry = createToolRegistry()
    registry.register(makeTool({ name: 'accident_get' }))
    const policy = createAgentPolicyEngine({ hasPermission: (user, key) => user.permissions.includes(key), registry })
    const viewer = makeUser('viewer-1', ['workbench.read'])
    const decision = policy.authorize({ user: viewer, toolName: 'accident_get', allowedTools: ['accident_get'] })
    expect(decision).toMatchObject({ allowed: false, reason: 'missing-permission:agent.use' })
  })

  it('rejects when the user lacks the domain permission', () => {
    const registry = createToolRegistry()
    registry.register(makeTool({ name: 'gnn_train', permission: 'model.manage', risk: 'critical', confirmation: 'always' }))
    const policy = createAgentPolicyEngine({ hasPermission: (user, key) => user.permissions.includes(key), registry })
    const analyst = makeUser('analyst-1', ['agent.use'])
    const decision = policy.authorize({ user: analyst, toolName: 'gnn_train', allowedTools: ['gnn_train'] })
    expect(decision).toMatchObject({ allowed: false, reason: 'missing-permission:model.manage' })
  })

  it('rejects when the tool is not in the per-run allowlist', () => {
    const registry = createToolRegistry()
    registry.register(makeTool({ name: 'accident_get' }))
    const policy = createAgentPolicyEngine({ hasPermission: () => true, registry })
    const analyst = makeUser('analyst-1', ['agent.use', 'workbench.read'])
    const decision = policy.authorize({ user: analyst, toolName: 'accident_get', allowedTools: ['workbench_overview'] })
    expect(decision).toMatchObject({ allowed: false, reason: 'not-in-allowlist' })
  })

  it('rejects disabled tools regardless of permission', () => {
    const registry = createToolRegistry()
    registry.register(makeTool({ name: 'experimental_tool', availability: 'disabled' }))
    const policy = createAgentPolicyEngine({ hasPermission: () => true, registry })
    const admin = makeUser('admin-1', ['agent.use', 'workbench.read'])
    const decision = policy.authorize({ user: admin, toolName: 'experimental_tool', allowedTools: ['experimental_tool'] })
    expect(decision).toMatchObject({ allowed: false, reason: 'tool-unavailable' })
  })

  it('requires confirmation for write and critical risk tools', () => {
    const registry = createToolRegistry()
    registry.register(makeTool({ name: 'warning_ack', permission: 'warning.ack', risk: 'write', confirmation: 'always' }))
    registry.register(makeTool({ name: 'gnn_train', permission: 'model.manage', risk: 'critical', confirmation: 'always' }))
    registry.register(makeTool({ name: 'report_export', permission: 'report.export', risk: 'write', confirmation: 'policy' }))
    const policy = createAgentPolicyEngine({ hasPermission: () => true, registry })
    const admin = makeUser('admin-1', ['agent.use', 'warning.ack', 'model.manage', 'report.export'])

    const writeDecision = policy.authorize({ user: admin, toolName: 'warning_ack', allowedTools: ['warning_ack'] })
    expect(writeDecision).toMatchObject({ allowed: true, requiresConfirmation: true })

    const criticalDecision = policy.authorize({ user: admin, toolName: 'gnn_train', allowedTools: ['gnn_train'] })
    expect(criticalDecision).toMatchObject({ allowed: true, requiresConfirmation: true })

    const policyWriteDecision = policy.authorize({ user: admin, toolName: 'report_export', allowedTools: ['report_export'] })
    expect(policyWriteDecision).toMatchObject({ allowed: true, requiresConfirmation: true })
  })

  it('requires confirmation when the tool explicitly asks even with read risk', () => {
    const registry = createToolRegistry()
    registry.register(makeTool({ name: 'special_gas_telemetry_replay', permission: 'analysis.run', risk: 'compute', confirmation: 'always' }))
    const policy = createAgentPolicyEngine({ hasPermission: () => true, registry })
    const analyst = makeUser('analyst-1', ['agent.use', 'analysis.run'])
    const decision = policy.authorize({ user: analyst, toolName: 'special_gas_telemetry_replay', allowedTools: ['special_gas_telemetry_replay'] })
    expect(decision).toMatchObject({ allowed: true, requiresConfirmation: true })
  })

  it('returns an unavailable decision for unknown tools without throwing', () => {
    const registry = createToolRegistry()
    const policy = createAgentPolicyEngine({ hasPermission: () => true, registry })
    const analyst = makeUser('analyst-1', ['agent.use'])
    const decision = policy.authorize({ user: analyst, toolName: 'ghost_tool', allowedTools: ['ghost_tool'] })
    expect(decision).toMatchObject({ allowed: false, reason: 'tool-not-found' })
  })

  it('aggregates the per-run allowlist from the registry when none is supplied', () => {
    const registry = createToolRegistry()
    registry.register(makeTool({ name: 'accident_get' }))
    registry.register(makeTool({ name: 'experimental_tool', availability: 'disabled' }))
    const policy = createAgentPolicyEngine({ hasPermission: () => true, registry })
    const analyst = makeUser('analyst-1', ['agent.use', 'workbench.read'])
    const decision = policy.authorize({ user: analyst, toolName: 'accident_get' })
    expect(decision).toMatchObject({ allowed: true, requiresConfirmation: false })
  })

  it('exposes error codes for downstream consumers', () => {
    expect(AGENT_ERROR_CODES.TOOL_NOT_ALLOWED).toBe('AGENT_TOOL_NOT_ALLOWED')
    expect(AGENT_ERROR_CODES.CONFIRMATION_REQUIRED).toBe('AGENT_CONFIRMATION_REQUIRED')
  })
})
