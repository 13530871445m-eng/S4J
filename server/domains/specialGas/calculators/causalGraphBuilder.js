function evidenceRefs(item, fallback) {
  const refs = item?.evidenceRefs || []
  return refs.length ? [...refs] : [fallback]
}

export function buildSpecialGasCausalGraph({ scenario = {}, fmea = {}, hazop = {}, lopa = {}, consequence = {}, evidence = [] } = {}) {
  const nodes = []
  const edges = []
  const add = (id, type, label, item, fallback) => { nodes.push({ id, type, label, evidenceRefs: type === 'equipment' ? [] : evidenceRefs(item, fallback) }); return id }
  const equipmentId = add(`equipment:${scenario.equipmentTemplateId || 'gas-cabinet-v1'}`, 'equipment', scenario.equipmentTemplateId || 'gas cabinet', scenario, 'equipment-template')
  for (const row of fmea.rows || []) {
    const id = add(`failure:${row.id}`, 'failure-mode', row.failureMode || row.id, row, evidence[0]?.id || 'fmea')
    edges.push({ source: equipmentId, target: id, relation: 'causes' })
  }
  for (const row of hazop.deviations || []) {
    const id = add(`deviation:${row.id}`, 'deviation', row.deviation || row.id, row, evidence[0]?.id || 'hazop')
    edges.push({ source: equipmentId, target: id, relation: 'enables' })
  }
  for (const layer of lopa.ipls || []) {
    const id = add(`barrier:${layer.id}`, 'barrier', layer.id, layer, evidence[0]?.id || 'lopa')
    edges.push({ source: equipmentId, target: id, relation: 'prevents' })
  }
  const releaseId = add('release:source', 'release', '泄漏源项', scenario, evidence[0]?.id || 'release')
  const consequenceId = add('consequence:threshold', 'consequence', '阈值后果', consequence, evidence[0]?.id || 'consequence')
  const managementId = add('management:review', 'management', '管理复核', scenario, evidence[0]?.id || 'management')
  edges.push({ source: equipmentId, target: releaseId, relation: 'enables' })
  edges.push({ source: releaseId, target: consequenceId, relation: 'mitigates' })
  edges.push({ source: managementId, target: equipmentId, relation: 'detects' })
  return { status: 'complete', nodes, edges, evidenceRefs: evidence.map((item) => item.id || item.sourceRef).filter(Boolean) }
}

