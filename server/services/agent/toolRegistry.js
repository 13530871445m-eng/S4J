import { AgentError, AGENT_ERROR_CODES } from './errors.js'
import { validateToolDefinition } from './contracts.js'

function toSummary(tool) {
  return {
    name: tool.name,
    version: tool.version,
    description: tool.description,
    inputSchema: tool.inputSchema,
    outputSchema: tool.outputSchema,
    permission: tool.permission,
    risk: tool.risk,
    execution: { ...tool.execution },
    confirmation: tool.confirmation,
    egress: tool.egress,
    availability: tool.availability
  }
}

export function createToolRegistry() {
  const tools = new Map()
  const handlers = new Map()

  function register(definition) {
    const frozen = validateToolDefinition(definition)
    if (tools.has(frozen.name)) {
      throw new AgentError(
        AGENT_ERROR_CODES.TOOL_INPUT_INVALID,
        `工具已存在：${frozen.name}`,
        { statusCode: 409, details: { name: frozen.name } }
      )
    }
    tools.set(frozen.name, frozen)
    handlers.set(frozen.name, frozen.handler)
    return frozen
  }

  function get(name) {
    if (!tools.has(name)) return null
    const tool = tools.get(name)
    return { ...tool, handler: handlers.get(name) }
  }

  function list({ availability } = {}) {
    const result = []
    for (const tool of tools.values()) {
      if (availability && tool.availability !== availability) continue
      result.push(toSummary(tool))
    }
    return result
  }

  function schemasFor(names = []) {
    const result = []
    for (const name of names) {
      const tool = tools.get(name)
      if (!tool) continue
      result.push(toSummary(tool))
    }
    return result
  }

  function availableToolNames() {
    const names = []
    for (const tool of tools.values()) {
      if (tool.availability !== 'disabled') names.push(tool.name)
    }
    return names
  }

  function getHandler(name) {
    return handlers.get(name) || null
  }

  return { register, get, list, schemasFor, availableToolNames, getHandler }
}
