export function validateAnalysisResult(result) {
  if (!result || typeof result !== 'object' || !result.status) {
    const error = new Error('分析结果缺少 status')
    error.code = 'INVALID_ANALYSIS_RESULT'
    throw error
  }
  return result
}

