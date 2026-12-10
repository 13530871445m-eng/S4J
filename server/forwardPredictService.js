/**
 * 兼容服务入口：返回相似历史案例中的后果经验分布。
 * 该结果不表示设备未来事故发生概率。
 */
import { predictConsequences } from './services/workbench/consequencePredictionEngine.js'

export async function buildForwardPredict(inputAccident, options = {}) {
  if (typeof options.getAllAccidents !== 'function') {
    return {
      status: 'data-insufficient',
      method: 'retrieval-weighted-empirical-distribution',
      sampleCount: 0,
      predictions: [],
      limitations: ['缺少 getAllAccidents 数据访问函数。']
    }
  }

  return predictConsequences(inputAccident, {
    accidents: options.getAllAccidents(),
    runPythonService: options.runPythonService,
    limit: options.limit
  })
}
