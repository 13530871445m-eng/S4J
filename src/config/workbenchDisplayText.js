export const TELEMETRY_SOURCE_LABELS = Object.freeze({
  real: '现场遥测',
  simulation: '仿真数据',
  replay: '历史回放',
  'file-replay': '文件回放'
})

export const TELEMETRY_QUALITY_LABELS = Object.freeze({
  good: '良好',
  degraded: '降级',
  stale: '过期',
  invalid: '无效',
  synthetic: '仿真生成',
  unverified: '未经现场验证'
})

export const CONNECTION_LABELS = Object.freeze({
  online: '连接正常',
  stale: '数据过期',
  offline: '未连接',
  error: '连接异常'
})

export const STATUS_LABELS = Object.freeze({
  research: '研究状态',
  warning: '预警',
  alarm: '报警',
  normal: '正常',
  failed: '失败',
  pending: '处理中',
  fallback: '降级结果',
  qualified: '已通过验证',
  'internally-validated': '内部验证通过',
  disabled: '已禁用',
  partial: '部分完成',
  running: '运行中',
  complete: '已完成',
  completed: '已完成',
  reviewed: '已复核',
  idle: '等待操作',
  exporting: '正在导出',
  exported: '已导出',
  valid: '有效',
  invalid: '无效',
  blocked: '已阻断',
  error: '异常',
  unknown: '未知',
  'data-insufficient': '数据不足',
  'not-evaluable': '不可评估',
  'not-applicable': '不适用'
})

export const ANALYSIS_SOURCE_LABELS = Object.freeze({
  node: '本地规则计算',
  'python-assisted': 'Python 辅助计算',
  simulation: '仿真计算',
  fallback: '降级结果'
})

export const TRACE_METHOD_LABELS = Object.freeze({
  'accimap-statistical': 'AcciMap 统计关联',
  'bn-posterior-ranking': '贝叶斯后验排序'
})

export function displayLabel(map, value, fallback = '未说明') {
  return map[String(value)] || fallback
}

export function releaseStatusTone(status) {
  if (status === 'disabled' || status === 'failed') return 'tone-danger'
  if (status === 'qualified') return 'tone-qualified'
  if (status === 'internally-validated') return 'tone-internal'
  if (status === 'research' || status === 'partial' || status === 'data-insufficient') return 'tone-caution'
  return 'tone-caution'
}

export function releaseStatusNote(status) {
  if (status === 'qualified') return ''
  if (status === 'internally-validated') return '内部验证通过，尚未经过外部复核'
  return '研究能力，不能作为已验证结论'
}
