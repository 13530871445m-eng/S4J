import { sha256Text } from './freeze.js'

function number(value) {
  return Number.isFinite(Number(value)) ? Number(value).toFixed(4) : '不可评估'
}

function interval(value) {
  if (!value || value.status !== 'evaluable') return '不可评估'
  return `${number(value.estimate)}（95% CI ${number(value.lower)}–${number(value.upper)}，n=${value.sampleSize}）`
}

function gateRows(result) {
  const failed = new Map((result.failures || []).map((item) => [item.code, item]))
  const rows = [
    ['RETRIEVAL_RECALL_AT_10', 'Recall@10', result.metrics?.retrieval?.test?.overall?.recallAt10?.mean, result.thresholds?.retrieval?.recallAt10, '≥'],
    ['RETRIEVAL_NDCG_AT_10', 'nDCG@10', result.metrics?.retrieval?.test?.overall?.ndcgAt10?.mean, result.thresholds?.retrieval?.ndcgAt10, '≥'],
    ['RETRIEVAL_MRR', 'MRR', result.metrics?.retrieval?.test?.overall?.mrr?.mean, result.thresholds?.retrieval?.mrr, '≥'],
    ['TRACE_NODE_PRECISION', '节点 Precision', result.metrics?.trace?.test?.overall?.nodePrecision?.value, result.thresholds?.trace?.nodePrecision, '≥'],
    ['TRACE_NODE_RECALL', '节点 Recall', result.metrics?.trace?.test?.overall?.nodeRecall?.value, result.thresholds?.trace?.nodeRecall, '≥'],
    ['TRACE_NODE_F1', '节点 F1', result.metrics?.trace?.test?.overall?.nodeF1?.value, result.thresholds?.trace?.nodeF1, '≥'],
    ['TRACE_LEVEL_MACRO_F1', '层级 Macro-F1', result.metrics?.trace?.test?.overall?.levelMacroF1?.value, result.thresholds?.trace?.levelMacroF1, '≥'],
    ['TRACE_EVIDENCE_SUPPORT_RATE', '证据支撑率', result.metrics?.trace?.test?.overall?.evidenceSupportRate?.value, result.thresholds?.trace?.evidenceSupportRate, '≥'],
    ['TRACE_UNSUPPORTED_NODE_RATE', '无依据节点比例', result.metrics?.trace?.test?.overall?.unsupportedNodeRate?.value, result.thresholds?.trace?.unsupportedNodeRateMax, '≤']
  ]
  return rows.map(([code, label, value, threshold, comparator]) =>
    `| ${label} | ${number(value)} | ${comparator} ${number(threshold)} | ${failed.has(code) ? '失败' : finiteOrMissing(value)} |`
  ).join('\n')
}

function finiteOrMissing(value) {
  return Number.isFinite(Number(value)) ? '通过' : '不可评估'
}

export function buildValidationReport(result) {
  if (!result || typeof result !== 'object') throw new TypeError('A validation result is required')
  const retrievalIntervals = result.confidenceIntervals?.retrieval || {}
  const traceIntervals = result.confidenceIntervals?.trace || {}
  const failureLines = (result.failures || []).length
    ? result.failures.map((item) => `- ${item.code}：${item.message}`).join('\n')
    : '- 无。全部冻结门槛通过。'
  const limitationLines = (result.limitations || []).map((item) => `- ${item}`).join('\n')
  const markdown = `# S4J 相似检索与事故溯源内部验证报告

## 结论

- 项目：${result.projectId}
- 验证状态：${result.validationStatus}
- 进程退出码：${result.exitCode}
- 冻结快照：${result.metadata?.snapshotHash || ''}
- 数据集签名：${result.metadata?.datasetSignature || ''}
- 算法版本：${result.metadata?.algorithmVersion || ''}
- 特征模式版本：${result.metadata?.featureSchemaVersion || ''}
- 案例：${result.metadata?.caseCount || 0} 条（校准 ${result.metadata?.calibrationCount || 0}，封闭测试 ${result.metadata?.sealedTestCount || 0}）
- 用户复核：${result.metadata?.reviewCount || 0} 条；必审 ${result.metadata?.requiredReviewCount || 0} 条

本报告仅支持内部验证状态；没有独立专业人员报告时不得升级为更高外部验证等级。

## 封闭测试集门槛

| 指标 | 实测值 | 冻结门槛 | 判定 |
|---|---:|---:|---|
${gateRows(result)}

## Bootstrap 95% 区间

- Recall@10：${interval(retrievalIntervals.recallAt10)}
- nDCG@10：${interval(retrievalIntervals.ndcgAt10)}
- MRR：${interval(retrievalIntervals.mrr)}
- 节点 Precision：${interval(traceIntervals.nodePrecision)}
- 节点 Recall：${interval(traceIntervals.nodeRecall)}
- 节点 F1：${interval(traceIntervals.nodeF1)}
- 层级 Macro-F1：${interval(traceIntervals.levelMacroF1)}
- 证据支撑率：${interval(traceIntervals.evidenceSupportRate)}
- 无依据节点比例：${interval(traceIntervals.unsupportedNodeRate)}

## 门禁失败

${failureLines}

## 已知限制

${limitationLines}

## 发布边界

AI 标注仅作为内部验证材料。当前结果包含 AI 双轮标注可能存在共同偏差、单一用户复核、事故来源网址缺失和行业覆盖不足等限制。只有所有冻结门槛通过时，模型状态才可标记为 internally-validated。
`
  const json = `${JSON.stringify(result, null, 2)}\n`
  return {
    json,
    markdown,
    fileHash: sha256Text(`${json}\n---MARKDOWN---\n${markdown}`)
  }
}
