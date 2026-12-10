import { COMPUTE_EXECUTION, READ_EXECUTION, ok, unavailable } from './toolHelpers.js'

const SCENARIO_EXECUTION = Object.freeze({
  ...COMPUTE_EXECUTION,
  timeoutMs: 60000,
  maxRetries: 0
})

function buildEvidenceRefs(scenarioType, result) {
  const refs = [`scenario:${scenarioType}:result`]
  if (result?.layers) {
    result.layers.forEach((_, idx) => refs.push(`scenario:${scenarioType}:layer:${idx}`))
  }
  return refs
}

export function registerScenarioTools(registry, deps) {
  registry.register({
    name: 'scenario_catalog',
    version: '1.0.0',
    description: '返回情景分析类型目录与输入要求。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    outputSchema: {
      type: 'object',
      properties: {
        types: { type: 'array' },
        inputs: { type: 'object' }
      }
    },
    permission: 'analysis.run',
    risk: 'read',
    execution: READ_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async (_input, context) => {
      try {
        const catalog = deps.getScenarioCatalog(context)
        return ok({
          types: catalog?.types || [],
          inputs: catalog?.inputs || {}
        })
      } catch (error) {
        return unavailable(error)
      }
    }
  })

  registry.register({
    name: 'scenario_trace_evaluate',
    version: '1.0.0',
    description: '运行情景溯源分析。',
    inputSchema: {
      type: 'object',
      properties: {
        scenarioType: { type: 'string' },
        inputs: { type: 'object' }
      },
      required: ['scenarioType', 'inputs'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        scenarioType: { type: 'string' },
        result: {},
        confidence: { type: ['string', 'null'] }
      }
    },
    permission: 'analysis.run',
    risk: 'compute',
    execution: SCENARIO_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async ({ scenarioType, inputs }, context) => {
      try {
        const evaluation = await deps.evaluateScenarioTrace({ scenarioType, inputs }, context)
        return ok({
          scenarioType,
          result: evaluation?.result ?? null,
          confidence: evaluation?.confidence ?? null
        }, {
          evidenceRefs: buildEvidenceRefs(scenarioType, evaluation?.result),
          modelStatus: 'research',
          limitations: ['scenario-research']
        })
      } catch (error) {
        return unavailable(error)
      }
    }
  })

  registry.register({
    name: 'scenario_warning_evaluate',
    version: '1.0.0',
    description: '运行情景预警分析。',
    inputSchema: {
      type: 'object',
      properties: {
        scenarioType: { type: 'string' },
        inputs: { type: 'object' }
      },
      required: ['scenarioType', 'inputs'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        scenarioType: { type: 'string' },
        result: {},
        confidence: { type: ['string', 'null'] }
      }
    },
    permission: 'analysis.run',
    risk: 'compute',
    execution: SCENARIO_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async ({ scenarioType, inputs }, context) => {
      try {
        const evaluation = await deps.evaluateScenarioWarning({ scenarioType, inputs }, context)
        return ok({
          scenarioType,
          result: evaluation?.result ?? null,
          confidence: evaluation?.confidence ?? null
        }, {
          evidenceRefs: buildEvidenceRefs(scenarioType, evaluation?.result),
          modelStatus: 'research',
          limitations: ['scenario-research']
        })
      } catch (error) {
        return unavailable(error)
      }
    }
  })

  registry.register({
    name: 'scenario_barrier_evaluate',
    version: '1.0.0',
    description: '运行情景屏障有效性评估。',
    inputSchema: {
      type: 'object',
      properties: {
        scenarioType: { type: 'string' },
        inputs: { type: 'object' }
      },
      required: ['scenarioType', 'inputs'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        scenarioType: { type: 'string' },
        result: {},
        confidence: { type: ['string', 'null'] }
      }
    },
    permission: 'analysis.run',
    risk: 'compute',
    execution: SCENARIO_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async ({ scenarioType, inputs }, context) => {
      try {
        const evaluation = await deps.evaluateScenarioBarrier({ scenarioType, inputs }, context)
        return ok({
          scenarioType,
          result: evaluation?.result ?? null,
          confidence: evaluation?.confidence ?? null
        }, {
          evidenceRefs: buildEvidenceRefs(scenarioType, evaluation?.result),
          modelStatus: 'research',
          limitations: ['scenario-research']
        })
      } catch (error) {
        return unavailable(error)
      }
    }
  })
}
