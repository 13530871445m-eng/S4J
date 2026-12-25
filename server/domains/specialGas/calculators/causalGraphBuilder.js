function evidenceRefs(item, fallback) {
  const refs = item?.evidenceRefs || []
  return refs.length ? [...refs] : [fallback]
}

function classifyBarrierRole(layer) {
  const text = `${layer?.id || ''} ${layer?.independentGroup || ''} ${layer?.kind || ''} ${layer?.label || ''}`.toLowerCase()
  if (/detect|sensor|gds|alarm/.test(text)) return 'detector'
  if (/shutdown|esd|esv|isolat|valve/.test(text)) return 'shutdown'
  return 'mitigation'
}

export function buildSpecialGasCausalGraph({ scenario = {}, interlock = {}, fmea = {}, hazop = {}, lopa = {}, consequence = {}, evidence = [] } = {}) {
  const nodes = []
  const edges = []
  const nodeIds = new Set()
  const edgeKeys = new Set()

  const addNode = (id, type, label, item, fallback) => {
    if (!nodeIds.has(id)) {
      nodes.push({ id, type, label, evidenceRefs: type === 'equipment' ? [] : evidenceRefs(item, fallback) })
      nodeIds.add(id)
    }
    return id
  }

  const addEdge = (source, target, relation) => {
    const key = `${source}->${target}:${relation}`
    if (!edgeKeys.has(key)) {
      edges.push({ source, target, relation })
      edgeKeys.add(key)
    }
  }

  const defaultEvidence = evidence[0]?.id || 'special-gas-evidence'
  const equipmentId = addNode(
    `equipment:${scenario.equipmentTemplateId || 'gas-cabinet-v1'}`,
    'equipment',
    scenario.equipmentTemplateId || 'gas cabinet',
    scenario,
    'equipment-template'
  )

  for (const row of fmea.rows || []) {
    const id = addNode(`failure:${row.id}`, 'failure-mode', row.failureMode || row.id, row, defaultEvidence)
    addEdge(equipmentId, id, 'causes')
  }

  for (const row of hazop.deviations || []) {
    const id = addNode(`deviation:${row.id}`, 'deviation', row.deviation || row.id, row, defaultEvidence)
    addEdge(equipmentId, id, 'enables')
  }

  const releaseId = addNode('release:source', 'release', '泄漏源项', scenario, defaultEvidence)
  const consequenceId = addNode('consequence:threshold', 'consequence', '阈值后果', consequence, defaultEvidence)
  const managementId = addNode('management:review', 'management', '管理复核', scenario, defaultEvidence)

  addEdge(managementId, equipmentId, 'governs')
  addEdge(equipmentId, releaseId, 'enables')
  addEdge(releaseId, consequenceId, 'causes')

  let detectorId = null
  let shutdownId = null
  const barrierEntries = []

  for (const layer of lopa.ipls || []) {
    const role = classifyBarrierRole(layer)
    const id = addNode(`barrier:${layer.id}`, 'barrier', layer.label || layer.id, layer, defaultEvidence)
    barrierEntries.push({ id, role })
    if (role === 'detector' && !detectorId) detectorId = id
    if (role === 'shutdown' && !shutdownId) shutdownId = id
  }

  if (!detectorId) {
    detectorId = addNode('barrier:detector', 'barrier', '气体探测器', interlock, defaultEvidence)
    barrierEntries.push({ id: detectorId, role: 'detector' })
  }
  if (!shutdownId) {
    shutdownId = addNode('barrier:shutdown', 'barrier', '紧急切断阀 ESD', interlock, defaultEvidence)
    barrierEntries.push({ id: shutdownId, role: 'shutdown' })
  }

  addEdge(detectorId, shutdownId, 'triggers')

  for (const { id, role } of barrierEntries) {
    if (role === 'detector') {
      addEdge(id, releaseId, 'detects')
    } else if (role === 'shutdown') {
      addEdge(id, releaseId, 'isolates')
    } else {
      addEdge(id, releaseId, 'mitigates')
    }
    addEdge(id, consequenceId, 'mitigates')
  }

  return {
    status: 'complete',
    nodes,
    edges,
    evidenceRefs: evidence.map((item) => item.id || item.sourceRef).filter(Boolean)
  }
}
