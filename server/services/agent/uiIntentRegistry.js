/**
 * server/services/agent/uiIntentRegistry.js
 * UI Intent 双侧白名单（后端侧）：只允许发出已登记的 UI intent，前端仅渲染同一份清单。
 * 未知、过期或未授权的 intent 不得被接受或渲染。
 */

const REGISTERED_INTENTS = Object.freeze({
  'artifact.report': { kind: 'report', label: '分析报告', whitelisted: true },
  'artifact.graph': { kind: 'chart-data', label: '因果图', whitelisted: true },
  'artifact.table': { kind: 'table', label: '数据表', whitelisted: true },
  'workbench.dispatch': { kind: 'ui-payload', label: '工作台分发', whitelisted: true },
  'special_gas.action': { kind: 'ui-payload', label: '特殊气体操作', whitelisted: true }
})

export function createUiIntentRegistry() {
  function isRegistered(intent) {
    return typeof intent === 'string' && Object.prototype.hasOwnProperty.call(REGISTERED_INTENTS, intent)
  }

  function resolve(intent) {
    if (!isRegistered(intent)) return null
    return { id: intent, ...REGISTERED_INTENTS[intent] }
  }

  function list() {
    return Object.entries(REGISTERED_INTENTS).map(([id, meta]) => ({ id, ...meta }))
  }

  // 过滤未知 intent，仅保留白名单内的项；返回原始 meta（含 kind/label）。
  function filter(intents = []) {
    if (!Array.isArray(intents)) return []
    return intents
      .map((intent) => (typeof intent === 'string' ? { id: intent } : intent))
      .filter((intent) => intent && isRegistered(intent.id))
      .map((intent) => ({ ...intent, ...REGISTERED_INTENTS[intent.id] }))
  }

  return { isRegistered, resolve, list, filter }
}