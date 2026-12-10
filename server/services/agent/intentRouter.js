const ACCIDENT_KEYWORDS = [
  '事故', '泄漏', '爆炸', '火灾', '中毒', '燃烧', '储罐', '化工', '复盘', '调查', '分析',
  '原因', '伤亡', '失控', '反应', '蒸气', '可燃', '有毒', '应急'
]
const SIMILAR_KEYWORDS = ['类似', '相似', '参考', '同类', '可借鉴']
const BARRIER_KEYWORDS = ['屏障', '防火堤', '防护层', '防护', '阻火']

function containsAny(text, keywords) {
  if (!text) return false
  const lower = String(text)
  return keywords.some((kw) => lower.includes(kw))
}

function hasValue(value) {
  return value !== undefined && value !== null && value !== ''
}

function routeDeterministic(input) {
  const message = input?.message || ''
  const hasAccidentId = hasValue(input?.accidentId) && Number.isFinite(Number(input.accidentId))
  const hasScenarioType = hasValue(input?.scenarioType)
  const hasScenarioInputs = hasValue(input?.inputs) && typeof input.inputs === 'object'
  const hasDescription = hasValue(input?.description)

  if (hasScenarioType && hasScenarioInputs) {
    return 'barrier_assessment'
  }
  if (hasAccidentId && containsAny(message, SIMILAR_KEYWORDS)) {
    return 'similar_case_learning'
  }
  if (hasAccidentId) {
    return 'accident_review'
  }
  if (hasDescription || containsAny(message, ACCIDENT_KEYWORDS)) {
    return 'new_accident_investigation'
  }
  if (containsAny(message, BARRIER_KEYWORDS)) {
    return 'barrier_assessment'
  }
  return null
}

function clarification(message) {
  return {
    playbookId: null,
    source: 'clarification',
    clarification: message || '无法识别分析意图，请补充事故 ID、事故描述或情景类型。',
    confidence: 0
  }
}

export function createIntentRouter({ registry, provider, providerOptions = {} } = {}) {
  function route(input) {
    const det = routeDeterministic(input)
    if (det) {
      return Promise.resolve({
        playbookId: det,
        source: 'deterministic',
        clarification: null,
        confidence: 1
      })
    }

    if (!provider || typeof provider.routeIntent !== 'function') {
      return Promise.resolve(clarification())
    }

    return Promise.resolve(
      provider.routeIntent(input, providerOptions)
    ).then((response) => {
      const candidate = response?.playbookId
      if (candidate === 'dynamic') {
        return {
          playbookId: 'dynamic',
          source: 'provider',
          clarification: null,
          confidence: Number(response?.confidence) || 0
        }
      }
      if (typeof candidate === 'string' && candidate && registry?.has(candidate)) {
        return {
          playbookId: candidate,
          source: 'provider',
          clarification: null,
          confidence: Number(response?.confidence) || 0
        }
      }
      return clarification(response?.clarification || 'Provider 返回的意图不在注册表中，请澄清分析目标。')
    }).catch(() => clarification())
  }

  return { route }
}
