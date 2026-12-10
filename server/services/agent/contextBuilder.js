import { sanitizeForProvider } from './egressSanitizer.js'

const ANSWER_RESERVE_TOKENS = 4096
const MESSAGE_BUDGET_RATIO = 0.6
const TOOL_BUDGET_RATIO = 0.25

function defaultMessageToText(message) {
  if (!message) return ''
  if (typeof message.content === 'string') return message.content
  if (message.content?.text) return String(message.content.text)
  if (message.content?.summary) return String(message.content.summary)
  return JSON.stringify(message.content || {})
}

export function createContextBuilder({
  sessions,
  retrieve,
  tokenEstimator,
  maxContextTokens = 128000
} = {}) {
  if (!sessions || typeof sessions.listMessages !== 'function') throw new TypeError('sessions.listMessages is required')
  if (typeof tokenEstimator !== 'function') throw new TypeError('tokenEstimator is required')

  function estimate(text) {
    return Math.max(1, Number(tokenEstimator(text)) || 0)
  }

  function messageTokens(msg) {
    if (msg && Number.isFinite(Number(msg.tokenCount))) return Number(msg.tokenCount)
    return estimate(defaultMessageToText(msg))
  }

  async function build({
    sessionId,
    userMessage,
    activeContext = {},
    providerCapabilities = {},
    egressMode = 'cloud-redacted',
    systemRules = [],
    evidenceIndex = new Map()
  } = {}) {
    const providerMax = Number(providerCapabilities.maxContextTokens) || maxContextTokens
    const messageBudget = Math.floor(providerMax * MESSAGE_BUDGET_RATIO)
    const toolBudget = Math.floor(providerMax * TOOL_BUDGET_RATIO)
    const answerReserve = ANSWER_RESERVE_TOKENS

    const messages = []

    for (const rule of systemRules) {
      messages.push(sanitizeMessage(rule, egressMode))
    }

    const historical = sessions.listMessages(sessionId) || []
    const sanitizedHistory = historical.map((m) => sanitizeMessage(m, egressMode))

    const currentUserTokens = messageTokens(userMessage)
    let remaining = messageBudget - currentUserTokens

    const kept = []
    for (let i = sanitizedHistory.length - 1; i >= 0; i--) {
      const msg = sanitizedHistory[i]
      const tokens = messageTokens(msg)
      if (tokens > remaining) break
      kept.unshift(msg)
      remaining -= tokens
    }

    const dropped = sanitizedHistory.slice(0, sanitizedHistory.length - kept.length)
    if (dropped.length > 0) {
      const summaryText = buildRollingSummary(dropped)
      messages.push({
        role: 'system',
        content: { summary: summaryText },
        tokenCount: estimate(summaryText)
      })
    }

    messages.push(...kept)

    if (userMessage) {
      messages.push(sanitizeMessage(userMessage, egressMode))
    }

    return {
      messages,
      evidenceIndex,
      activeContext,
      budget: {
        maxContextTokens: providerMax,
        messageBudgetTokens: messageBudget,
        toolBudgetTokens: toolBudget,
        answerReserveTokens: answerReserve,
        usedTokens: messages.reduce((sum, m) => sum + messageTokens(m), 0)
      }
    }
  }

  return { build }
}

function sanitizeMessage(message, egressMode) {
  if (egressMode === 'local-raw') return message
  return {
    ...message,
    content: sanitizeForProvider(message.content, { mode: egressMode })
  }
}

function buildRollingSummary(droppedMessages) {
  const userTurns = droppedMessages
    .filter((m) => m.role === 'user')
    .map((m) => defaultMessageToText(m))
    .filter(Boolean)
  const assistantTurns = droppedMessages
    .filter((m) => m.role === 'assistant')
    .map((m) => defaultMessageToText(m))
    .filter(Boolean)

  const parts = []
  if (userTurns.length > 0) {
    parts.push(`用户曾询问：${userTurns.slice(0, 5).join('；')}`)
  }
  if (assistantTurns.length > 0) {
    parts.push(`助手已回答：${assistantTurns.slice(0, 5).join('；')}`)
  }
  if (parts.length === 0) {
    parts.push(`已省略 ${droppedMessages.length} 条历史消息。`)
  }
  return parts.join('。')
}
