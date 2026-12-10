import { READ_EXECUTION, ok, unavailable } from './toolHelpers.js'

export function registerTrustTools(registry, deps) {
  registry.register({
    name: 'trust_catalog',
    version: '1.0.0',
    description: '返回工作台信任目录（数据源与模型注册表），不虚构置信度。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    outputSchema: {
      type: 'object',
      properties: {
        sources: { type: 'array' },
        models: { type: 'array' }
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
        const runtime = deps.getWorkbenchTrustRuntime(context)
        const sources = (runtime?.sourceRegistry || []).map((source) => ({
          id: source.id,
          name: source.name,
          status: source.status
        }))
        const models = (runtime?.modelRegistry || []).map((model) => ({
          id: model.id,
          name: model.name,
          releaseStatus: model.releaseStatus
        }))
        return ok({ sources, models })
      } catch (error) {
        return unavailable(error)
      }
    }
  })
}
