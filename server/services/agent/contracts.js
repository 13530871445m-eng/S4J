import Ajv from 'ajv'
import { AgentError, AGENT_ERROR_CODES } from './errors.js'

const ajv = new Ajv({ allErrors: true, strict: true })
const definitionSchema = {
  type: 'object', required: ['name','version','description','inputSchema','outputSchema','permission','risk','execution','confirmation','egress','availability','handler'],
  properties: {
    name: { type: 'string', pattern: '^[a-z][a-z0-9_]*$' }, version: { type: 'string', minLength: 1 },
    description: { type: 'string', minLength: 1 }, inputSchema: { type: 'object' }, outputSchema: { type: 'object' },
    permission: { type: 'string', minLength: 1 }, risk: { enum: ['read','compute','external','write','critical'] },
    execution: { type: 'object', additionalProperties: false, required: ['timeoutMs','maxOutputBytes','concurrencyGroup','parallelizable','idempotent','maxRetries'], properties: {
      timeoutMs: { type: 'integer', minimum: 1 }, maxOutputBytes: { type: 'integer', minimum: 1024 }, concurrencyGroup: { type: 'string', minLength: 1 },
      parallelizable: { type: 'boolean' }, idempotent: { type: 'boolean' }, maxRetries: { type: 'integer', minimum: 0, maximum: 2 }
    } },
    confirmation: { enum: ['never','always','policy'] }, egress: { enum: ['local-only','redacted-cloud-ok'] },
    availability: { enum: ['production','research','disabled'] }, handler: {}
  }, additionalProperties: false
}
const validateDefinition = ajv.compile(definitionSchema)

export function validateToolDefinition(definition) {
  if (!validateDefinition(definition) || typeof definition.handler !== 'function') {
    throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, '工具定义不合法。', { details: { errors: validateDefinition.errors || [] } })
  }
  return Object.freeze({ ...definition, execution: Object.freeze({ ...definition.execution }) })
}

export function normalizeToolResult(input = {}) {
  return {
    status: input.status || 'failed', data: input.data ?? null,
    evidenceRefs: Array.isArray(input.evidenceRefs) ? input.evidenceRefs.map(String) : [],
    limitations: Array.isArray(input.limitations) ? input.limitations.map(String) : [],
    modelStatus: input.modelStatus || null, artifacts: Array.isArray(input.artifacts) ? input.artifacts : [],
    uiIntents: Array.isArray(input.uiIntents) ? input.uiIntents : [],
    metrics: { elapsedMs: Number(input.metrics?.elapsedMs) || 0 }, error: input.error || null,
    confirmation: input.confirmation || null
  }
}
