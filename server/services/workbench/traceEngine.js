import { SECONDARY_CAUSES } from '../../../shared/config/accimapLevels.js'
import { buildAccimapLayers } from './accimapLayers.js'
import { buildEvidenceRecords } from './evidenceService.js'
import { retrieveSimilarCases } from './retrievalService.js'
import { buildCausalGraph } from './causalGraph.js'

function splitFacts(value) {
  return String(value ?? '')
    .split(/[；;。\n]+/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 2)
}

function evidenceRef(caseId, sourceField) {
  return `case:${caseId || 'unknown'}:${sourceField}`
}

function mappedAccimapNodes(accident) {
  const caseId = String(accident?.id ?? '')
  const causeNums = Array.isArray(accident?.accimapCauses)
    ? [...new Set(accident.accimapCauses.map(Number).filter(Number.isFinite))]
    : []

  if (causeNums.length > 0) {
    return causeNums.flatMap((num) => {
      const cause = SECONDARY_CAUSES.find((item) => item.num === num)
      if (!cause) return []
      const sourceField = cause.levelId <= 2 ? '直接原因' : '间接原因'
      return [{
        id: `accimap:${num}`,
        label: cause.label,
        type: 'accimap-cause',
        accimapLevel: cause.levelId,
        evidenceRefs: [evidenceRef(caseId, sourceField)],
        sourceField,
        validationStatus: 'research',
        mappingMethod: 'stored-accimap-cause'
      }]
    })
  }

  return [
    ...splitFacts(accident?.直接原因).map((label, index) => ({
      id: `reported-direct:${index + 1}`,
      label,
      type: 'reported-cause',
      accimapLevel: 1,
      evidenceRefs: [evidenceRef(caseId, '直接原因')],
      sourceField: '直接原因',
      validationStatus: 'research',
      mappingMethod: 'reported-field-default-level'
    })),
    ...splitFacts(accident?.间接原因).map((label, index) => ({
      id: `reported-indirect:${index + 1}`,
      label,
      type: 'reported-cause',
      accimapLevel: 4,
      evidenceRefs: [evidenceRef(caseId, '间接原因')],
      sourceField: '间接原因',
      validationStatus: 'research',
      mappingMethod: 'reported-field-default-level'
    }))
  ]
}

export async function traceAccident(accident, options = {}) {
  if (!accident) {
    return {
      status: 'data-insufficient',
      method: 'none',
      evidence: [],
      nodes: [],
      accimapLayers: buildAccimapLayers(),
      graph: { nodes: [], edges: [] },
      similarCases: [],
      limitations: ['缺少事故记录，无法执行溯源。']
    }
  }

  const accidents = Array.isArray(options.accidents) ? options.accidents : []
  const evidence = buildEvidenceRecords(accident, {
    algorithmVersion: options.algorithmVersion || 'trace-accimap-1.0.0'
  })
  const retrieval = options.retrieval
    ? {
      ...options.retrieval,
      items: Array.isArray(options.retrieval.items)
        ? options.retrieval.items.slice(0, options.similarLimit || 8)
        : []
    }
    : await retrieveSimilarCases(accident, accidents, {
      runPythonService: options.runPythonService,
      limit: options.similarLimit || 8
    })
  let nodes = mappedAccimapNodes(accident)
  let method = 'accimap-statistical'
  let status = retrieval.status === 'pending' ? 'partial' : 'research'
  const limitations = [...retrieval.limitations]

  const qualifiedModel = options.modelRegistry?.resolveForRelease?.('trace') || null
  if (qualifiedModel && typeof options.runBnRanking === 'function') {
    const ranked = await options.runBnRanking({ accident, evidence, nodes })
    if (Array.isArray(ranked) && ranked.length > 0) {
      const byId = new Map(ranked.map((item) => [String(item.id), item]))
      nodes = nodes
        .map((node) => ({ ...node, posteriorRank: byId.get(node.id)?.rank ?? null }))
        .sort((left, right) => (left.posteriorRank ?? Number.MAX_SAFE_INTEGER) - (right.posteriorRank ?? Number.MAX_SAFE_INTEGER))
      method = 'bn-posterior-ranking'
      status = 'qualified'
    } else {
      limitations.push('合格 BN 模型未返回可用排序，保留统计关联结果。')
    }
  } else {
    limitations.push('没有通过验证且具备可追溯 CPD 的 BN 模型，当前仅展示 AcciMap 统计关联。')
  }

  const graph = buildCausalGraph(accident, {
    algorithmVersion: options.algorithmVersion || 'trace-accimap-1.0.0'
  })
  const directNodes = nodes.filter((node) => node.accimapLevel <= 2)
  const indirectNodes = nodes.filter((node) => node.accimapLevel > 2)
  const accimapLayers = buildAccimapLayers({ nodes, totalSamples: accidents.length })

  return {
    status,
    method,
    algorithmVersion: options.algorithmVersion || 'trace-accimap-1.0.0',
    modelId: qualifiedModel?.id || 'accimap-trace',
    evidence,
    nodes,
    accimapLayers,
    graph,
    retrieval,
    similarCases: retrieval.items,
    topDirectCauses: directNodes.map((node) => ({ label: node.label, count: 1, evidenceRefs: node.evidenceRefs })),
    topIndirectCauses: indirectNodes.map((node) => ({ label: node.label, count: 1, evidenceRefs: node.evidenceRefs })),
    trace: {
      totalSamples: accidents.length,
      similarSampleCount: retrieval.items.length,
      method,
      bnStatus: method === 'bn-posterior-ranking' ? 'qualified' : 'disabled'
    },
    limitations
  }
}
