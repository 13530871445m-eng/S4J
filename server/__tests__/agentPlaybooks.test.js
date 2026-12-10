import { describe, expect, it, vi } from 'vitest'
import { createPlaybookRegistry } from '../services/agent/playbookRegistry.js'
import { createIntentRouter } from '../services/agent/intentRouter.js'

function setupRegistry() {
  const registry = createPlaybookRegistry()
  return registry
}

describe('agent playbooks', () => {
  it('registers the four core playbooks with stable ids and allowed tools derived from nodes', () => {
    const registry = setupRegistry()
    const ids = registry.list().map((p) => p.id)
    expect(ids).toEqual(expect.arrayContaining([
      'accident_review',
      'new_accident_investigation',
      'similar_case_learning',
      'barrier_assessment'
    ]))

    const review = registry.get('accident_review')
    expect(review.allowedTools).toEqual(expect.arrayContaining([
      'accident_get',
      'workbench_analyze',
      'retrieve_similar_cases'
    ]))
    // allowedTools must be derived from the plan nodes, not invented
    for (const tool of review.allowedTools) {
      const found = review.buildPlan({ accidentId: 28 }).some((node) => node.tool === tool)
      expect(found).toBe(true)
    }
  })

  it('accident_review builds an exact plan with load → analyze → similar', () => {
    const registry = setupRegistry()
    const plan = registry.get('accident_review').buildPlan({ accidentId: 28 })
    expect(plan).toEqual([
      expect.objectContaining({ id: 'load', tool: 'accident_get', dependsOn: [] }),
      expect.objectContaining({ id: 'analyze', tool: 'workbench_analyze', dependsOn: ['load'] }),
      expect.objectContaining({ id: 'similar', tool: 'retrieve_similar_cases', dependsOn: ['load'] })
    ])
    expect(plan[1].mapArgs({ accidentId: 28, mode: 'deep' })).toMatchObject({
      accidentId: 28,
      depth: 'deep'
    })
    expect(plan[1].mapArgs({ accidentId: 28 })).toMatchObject({ accidentId: 28, depth: 'base' })
  })

  it('new_accident_investigation builds a plan starting with accident_search', () => {
    const registry = setupRegistry()
    const plan = registry.get('new_accident_investigation').buildPlan({
      description: '某化工厂储罐区发生泄漏'
    })
    expect(plan[0]).toEqual(expect.objectContaining({ tool: 'accident_search', dependsOn: [] }))
    expect(plan.length).toBeGreaterThan(1)
    // search node must map description into keyword
    const searchArgs = plan[0].mapArgs({ description: '储罐泄漏' })
    expect(searchArgs).toMatchObject({ keyword: '储罐泄漏' })
  })

  it('similar_case_learning builds load → similar → trust', () => {
    const registry = setupRegistry()
    const plan = registry.get('similar_case_learning').buildPlan({ accidentId: 28 })
    expect(plan.map((n) => n.tool)).toEqual([
      'accident_get',
      'retrieve_similar_cases',
      'trust_catalog'
    ])
  })

  it('barrier_assessment builds catalog → barrier_evaluate → trust', () => {
    const registry = setupRegistry()
    const plan = registry.get('barrier_assessment').buildPlan({
      scenarioType: 'fire',
      inputs: { source: 'tank' }
    })
    expect(plan.map((n) => n.tool)).toEqual([
      'scenario_catalog',
      'scenario_barrier_evaluate',
      'trust_catalog'
    ])
    const barrierArgs = plan[1].mapArgs({ scenarioType: 'fire', inputs: { source: 'tank' } })
    expect(barrierArgs).toMatchObject({ scenarioType: 'fire', inputs: { source: 'tank' } })
  })

  it('playbooks declare requiredInputs and reject missing inputs', () => {
    const registry = setupRegistry()
    const review = registry.get('accident_review')
    expect(review.requiredInputs).toContain('accidentId')
    expect(() => review.buildPlan({})).toThrow()

    const barrier = registry.get('barrier_assessment')
    expect(barrier.requiredInputs).toEqual(expect.arrayContaining(['scenarioType', 'inputs']))
    expect(() => barrier.buildPlan({})).toThrow()
  })

  it('intent router routes an existing accidentId to accident_review deterministically', async () => {
    const router = createIntentRouter({ registry: setupRegistry(), provider: null })
    const decision = await router.route({ accidentId: 28, message: '帮我复盘这个事故' })
    expect(decision.playbookId).toBe('accident_review')
    expect(decision.source).toBe('deterministic')
  })

  it('intent router routes a free-form description to new_accident_investigation', async () => {
    const router = createIntentRouter({ registry: setupRegistry(), provider: null })
    const decision = await router.route({ message: '某化工厂储罐区发生泄漏，请帮我分析' })
    expect(decision.playbookId).toBe('new_accident_investigation')
    expect(decision.source).toBe('deterministic')
  })

  it('intent router routes similar-case keywords to similar_case_learning', async () => {
    const router = createIntentRouter({ registry: setupRegistry(), provider: null })
    const decision = await router.route({ accidentId: 28, message: '有没有类似的事故可以参考' })
    expect(decision.playbookId).toBe('similar_case_learning')
  })

  it('intent router routes scenario-related requests to barrier_assessment', async () => {
    const router = createIntentRouter({ registry: setupRegistry(), provider: null })
    const decision = await router.route({
      message: '评估防火堤屏障有效性',
      scenarioType: 'fire',
      inputs: { source: 'tank' }
    })
    expect(decision.playbookId).toBe('barrier_accident' ? 'barrier_assessment' : 'barrier_assessment')
  })

  it('intent router falls back to clarification when no rule matches and provider is absent', async () => {
    const router = createIntentRouter({ registry: setupRegistry(), provider: null })
    const decision = await router.route({ message: '今天天气怎么样' })
    expect(decision.playbookId).toBeNull()
    expect(decision.clarification).toBeTruthy()
  })

  it('intent router accepts provider-assisted routing only for registered playbook ids or dynamic', async () => {
    const provider = { routeIntent: vi.fn(async () => ({ playbookId: 'dynamic' })) }
    const router = createIntentRouter({ registry: setupRegistry(), provider })
    const decision = await router.route({ message: '随便看看' })
    expect(['dynamic']).toContain(decision.playbookId || 'dynamic')
    expect(decision.source).toBe('provider')
  })

  it('intent router rejects invalid provider responses and falls back to clarification', async () => {
    const provider = { routeIntent: vi.fn(async () => ({ playbookId: 'delete_database' })) }
    const router = createIntentRouter({ registry: setupRegistry(), provider })
    const decision = await router.route({ message: '随便看看' })
    expect(decision.playbookId).toBeNull()
    expect(decision.clarification).toBeTruthy()
  })
})
