import { READ_EXECUTION, ok, unavailable } from './toolHelpers.js'

export function registerTelemetryTools(registry, deps) {
  registry.register({
    name: 'telemetry_capabilities',
    version: '1.0.0',
    description: '返回遥测数据提供方与仿真标记。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    outputSchema: {
      type: 'object',
      properties: {
        providers: { type: 'array' },
        simulation: { type: 'boolean' }
      }
    },
    permission: 'monitor.read',
    risk: 'read',
    execution: READ_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async (_input, context) => {
      try {
        const capabilities = await deps.getTelemetryCapabilities(context)
        const limitations = capabilities?.simulation ? ['simulation-data'] : []
        return ok({
          providers: capabilities?.providers || [],
          simulation: Boolean(capabilities?.simulation)
        }, { limitations })
      } catch (error) {
        return unavailable(error)
      }
    }
  })

  registry.register({
    name: 'telemetry_snapshot',
    version: '1.0.0',
    description: '返回当前遥测快照（含传感器读数与仿真标记）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    outputSchema: {
      type: 'object',
      properties: {
        timestamp: { type: 'string' },
        sensors: { type: 'array' },
        simulation: { type: 'boolean' }
      }
    },
    permission: 'monitor.read',
    risk: 'read',
    execution: READ_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async (_input, context) => {
      try {
        const snapshot = await deps.getTelemetrySnapshot(context)
        const limitations = snapshot?.simulation ? ['simulation-data'] : []
        return ok({
          timestamp: snapshot?.timestamp || null,
          sensors: snapshot?.sensors || [],
          simulation: Boolean(snapshot?.simulation)
        }, { limitations })
      } catch (error) {
        return unavailable(error)
      }
    }
  })

  registry.register({
    name: 'warnings_list',
    version: '1.0.0',
    description: '返回最近的预警事件列表。',
    inputSchema: {
      type: 'object',
      properties: {
        providerId: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 100 }
      },
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        items: { type: 'array' }
      }
    },
    permission: 'monitor.read',
    risk: 'read',
    execution: READ_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async ({ providerId, limit }, context) => {
      try {
        const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 100)
        const events = (await deps.listWarningEvents({ providerId, limit: safeLimit }, context)) || []
        return ok({ items: events })
      } catch (error) {
        return unavailable(error)
      }
    }
  })
}
