import { AgentError, AGENT_ERROR_CODES } from './errors.js'

function deepCopyPlan(plan) {
  return plan.map((node) => ({
    id: node.id,
    tool: node.tool,
    dependsOn: [...node.dependsOn],
    mapArgs: node.mapArgs,
    conditional: node.conditional === true ? true : undefined
  }))
}

function deriveAllowedTools(plan) {
  const seen = new Set()
  const result = []
  for (const node of plan) {
    if (!seen.has(node.tool)) {
      seen.add(node.tool)
      result.push(node.tool)
    }
  }
  return result
}

export function createPlaybookRegistry() {
  const playbooks = new Map()

  function register(definition) {
    if (!definition?.id || !definition?.description || !Array.isArray(definition?.requiredInputs) || !Array.isArray(definition?.plan)) {
      throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'Playbook 定义不合法。')
    }
    if (playbooks.has(definition.id)) {
      throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, `Playbook 已存在：${definition.id}`)
    }
    const plan = definition.plan
    const playbook = {
      id: definition.id,
      description: definition.description,
      requiredInputs: Object.freeze([...definition.requiredInputs]),
      allowedTools: Object.freeze(deriveAllowedTools(plan)),
      buildPlan: (input) => {
        for (const key of definition.requiredInputs) {
          if (input?.[key] === undefined || input?.[key] === null || input?.[key] === '') {
            throw new AgentError(
              AGENT_ERROR_CODES.TOOL_INPUT_INVALID,
              `Playbook ${definition.id} 缺少必需输入：${key}`
            )
          }
        }
        return deepCopyPlan(plan)
      }
    }
    playbooks.set(playbook.id, Object.freeze(playbook))
    return playbook
  }

  function get(id) {
    return playbooks.get(id) || null
  }

  function list() {
    return Array.from(playbooks.values())
  }

  function has(id) {
    return playbooks.has(id)
  }

  registerCorePlaybooks(register)
  return { register, get, list, has }
}

function registerCorePlaybooks(register) {
  register({
    id: 'accident_review',
    description: '对已存在的事故进行复盘分析，生成基础分析、相似案例与信任评估。',
    requiredInputs: ['accidentId'],
    plan: [
      {
        id: 'load',
        tool: 'accident_get',
        dependsOn: [],
        mapArgs: (input) => ({ accidentId: Number(input.accidentId) })
      },
      {
        id: 'analyze',
        tool: 'workbench_analyze',
        dependsOn: ['load'],
        mapArgs: (input) => ({
          accidentId: Number(input.accidentId),
          depth: input.mode === 'deep' ? 'deep' : 'base'
        })
      },
      {
        id: 'similar',
        tool: 'retrieve_similar_cases',
        dependsOn: ['load'],
        mapArgs: (input) => ({ accidentId: Number(input.accidentId), limit: 5 })
      }
    ]
  })

  register({
    id: 'new_accident_investigation',
    description: '基于自由文本描述对新事故进行调查，先检索历史事故，再结合遥测与工作台概览。',
    requiredInputs: ['description'],
    plan: [
      {
        id: 'search',
        tool: 'accident_search',
        dependsOn: [],
        mapArgs: (input) => ({ keyword: String(input.description || '').slice(0, 64), limit: 20 })
      },
      {
        id: 'overview',
        tool: 'workbench_overview',
        dependsOn: [],
        mapArgs: () => ({})
      },
      {
        id: 'telemetry',
        tool: 'telemetry_snapshot',
        dependsOn: [],
        mapArgs: () => ({})
      }
    ]
  })

  register({
    id: 'similar_case_learning',
    description: '以指定事故为锚点检索相似历史案例，并附信任目录供参考。',
    requiredInputs: ['accidentId'],
    plan: [
      {
        id: 'load',
        tool: 'accident_get',
        dependsOn: [],
        mapArgs: (input) => ({ accidentId: Number(input.accidentId) })
      },
      {
        id: 'similar',
        tool: 'retrieve_similar_cases',
        dependsOn: ['load'],
        mapArgs: (input) => ({ accidentId: Number(input.accidentId), limit: 5 })
      },
      {
        id: 'trust',
        tool: 'trust_catalog',
        dependsOn: [],
        mapArgs: () => ({})
      }
    ]
  })

  register({
    id: 'barrier_assessment',
    description: '评估指定情景的屏障有效性，先加载情景目录，再运行屏障评估并附信任目录。',
    requiredInputs: ['scenarioType', 'inputs'],
    plan: [
      {
        id: 'catalog',
        tool: 'scenario_catalog',
        dependsOn: [],
        mapArgs: () => ({})
      },
      {
        id: 'barrier',
        tool: 'scenario_barrier_evaluate',
        dependsOn: ['catalog'],
        mapArgs: (input) => ({
          scenarioType: String(input.scenarioType),
          inputs: input.inputs
        })
      },
      {
        id: 'trust',
        tool: 'trust_catalog',
        dependsOn: [],
        mapArgs: () => ({})
      }
    ]
  })

  register({
    id: 'root_cause_review',
    description: '对指定事故进行深层根因复盘：加载事故、深度分析、贝叶斯推理、因果反事实与相似案例，研究工具被标记为条件节点。',
    requiredInputs: ['accidentId'],
    plan: [
      {
        id: 'load',
        tool: 'accident_get',
        dependsOn: [],
        mapArgs: (input) => ({ accidentId: Number(input.accidentId) })
      },
      {
        id: 'analyze',
        tool: 'workbench_analyze',
        dependsOn: ['load'],
        mapArgs: (input) => ({ accidentId: Number(input.accidentId), depth: 'deep' })
      },
      {
        id: 'bn',
        tool: 'bn_inference',
        dependsOn: ['analyze'],
        conditional: true,
        mapArgs: (input) => ({ accidentId: Number(input.accidentId) })
      },
      {
        id: 'counterfactual',
        tool: 'causal_counterfactual',
        dependsOn: ['analyze'],
        conditional: true,
        mapArgs: (input) => ({ accidentId: Number(input.accidentId) })
      },
      {
        id: 'similar',
        tool: 'retrieve_similar_cases',
        dependsOn: ['load'],
        mapArgs: (input) => ({ accidentId: Number(input.accidentId), limit: 5 })
      }
    ]
  })

  register({
    id: 'classification_check',
    description: '对指定事故进行类别核对：加载事故、获取工作台概览、检索相似案例并做语义文本比对，语义比对为条件节点。',
    requiredInputs: ['accidentId'],
    plan: [
      {
        id: 'load',
        tool: 'accident_get',
        dependsOn: [],
        mapArgs: (input) => ({ accidentId: Number(input.accidentId) })
      },
      {
        id: 'overview',
        tool: 'workbench_overview',
        dependsOn: [],
        mapArgs: () => ({})
      },
      {
        id: 'similar',
        tool: 'retrieve_similar_cases',
        dependsOn: ['load'],
        mapArgs: (input) => ({ accidentId: Number(input.accidentId), limit: 5 })
      },
      {
        id: 'compare',
        tool: 'semantic_compare_texts',
        dependsOn: ['similar'],
        conditional: true,
        mapArgs: () => ({})
      }
    ]
  })
}
