export function buildFmea({ equipment = {}, scenario = {} } = {}) {
  const components = equipment.components || [
    { id: 'gas-connection', name: '气体连接件', function: '保持气密', failureMode: 'connection leak' },
    { id: 'detector', name: '气体探测器', function: '检测泄漏', failureMode: 'late detection' },
    { id: 'shutdown', name: '自动切断', function: '切断源项', failureMode: 'shutdown unavailable' }
  ]
  const rows = components.map((component, index) => ({
    id: component.id || `fmea-${index + 1}`,
    component: component.name || component.id,
    function: component.function || '执行安全功能',
    failureMode: component.failureMode || '未定义失效',
    causes: component.causes || ['场景输入或设备退化'],
    localEffect: component.localEffect || '屏障性能下降',
    systemEffect: component.systemEffect || '可能增加释放后果',
    detection: component.detection || '由探测器或巡检发现',
    barriers: component.barriers || equipment.barrierIds || [],
    severity: Number(component.severity || 5),
    occurrence: Number(component.occurrence || 5),
    detectability: Number(component.detectability || 5),
    rankingScore: Number(component.severity || 5) * Number(component.occurrence || 5) * Number(component.detectability || 5),
    notProbability: true,
    evidenceRefs: component.evidenceRefs || scenario.evidenceRefs || ['equipment-template']
  }))
  return { status: 'complete', scenarioId: scenario.id || null, rows, limitations: ['RPN 仅为排序分数，不是失效概率'] }
}

