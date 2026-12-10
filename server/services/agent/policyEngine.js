import { AgentError, AGENT_ERROR_CODES } from './errors.js'

const CONFIRMATION_RISKS = new Set(['write', 'critical'])
const AGENT_USE = 'agent.use'

export function createAgentPolicyEngine({ hasPermission, registry, now = () => new Date().toISOString() } = {}) {
  if (typeof hasPermission !== 'function') throw new TypeError('hasPermission is required')
  if (!registry || typeof registry.get !== 'function') throw new TypeError('registry is required')

  function authorize({ user, toolName, allowedTools } = {}) {
    const tool = registry.get(toolName)
    if (!tool) {
      return { allowed: false, requiresConfirmation: false, reason: 'tool-not-found', tool: null, decidedAt: now() }
    }

    const effectiveAllowlist = Array.isArray(allowedTools)
      ? allowedTools
      : registry.availableToolNames()

    if (!effectiveAllowlist.includes(toolName)) {
      return { allowed: false, requiresConfirmation: false, reason: 'not-in-allowlist', tool: null, decidedAt: now() }
    }

    if (tool.availability === 'disabled') {
      return { allowed: false, requiresConfirmation: false, reason: 'tool-unavailable', tool: null, decidedAt: now() }
    }

    if (!hasPermission(user, AGENT_USE)) {
      return { allowed: false, requiresConfirmation: false, reason: `missing-permission:${AGENT_USE}`, tool: null, decidedAt: now() }
    }

    if (!hasPermission(user, tool.permission)) {
      return { allowed: false, requiresConfirmation: false, reason: `missing-permission:${tool.permission}`, tool: null, decidedAt: now() }
    }

    const requiresConfirmation = CONFIRMATION_RISKS.has(tool.risk) || tool.confirmation === 'always'

    return {
      allowed: true,
      requiresConfirmation,
      reason: null,
      tool,
      decidedAt: now()
    }
  }

  function authorizeOrThrow(input) {
    const decision = authorize(input)
    if (!decision.allowed) {
      const code = mapReasonToCode(decision.reason)
      throw new AgentError(code, describeReason(decision.reason), { statusCode: mapReasonToStatus(decision.reason) })
    }
    return decision
  }

  return { authorize, authorizeOrThrow }
}

function mapReasonToCode(reason) {
  if (reason === 'tool-not-found' || reason === 'not-in-allowlist' || reason === 'tool-unavailable') {
    return AGENT_ERROR_CODES.TOOL_NOT_ALLOWED
  }
  if (reason && reason.startsWith('missing-permission:')) {
    return AGENT_ERROR_CODES.PERMISSION_DENIED
  }
  return AGENT_ERROR_CODES.TOOL_NOT_ALLOWED
}

function mapReasonToStatus(reason) {
  if (reason === 'tool-not-found') return 404
  if (reason === 'not-in-allowlist' || reason === 'tool-unavailable') return 403
  if (reason && reason.startsWith('missing-permission:')) return 403
  return 403
}

function describeReason(reason) {
  if (reason === 'tool-not-found') return '工具不存在。'
  if (reason === 'not-in-allowlist') return '工具不在本轮可用集合中。'
  if (reason === 'tool-unavailable') return '工具当前不可用。'
  if (reason && reason.startsWith('missing-permission:')) {
    return `缺少权限：${reason.slice('missing-permission:'.length)}`
  }
  return '工具调用被拒绝。'
}
