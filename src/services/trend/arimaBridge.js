/**
 * Holt-Winters / ARIMA 趋势 (Hyndman 2018; Box-Jenkins 1970)
 * 调 Python statsmodels 服务, 失败降级为 OLS
 */
import { apiJson } from '../apiClient.js'

export async function arimaForecast(years, counts, steps = 3) {
  try {
    const data = await apiJson('/trend/forecast', {
      method: 'POST',
      body: JSON.stringify({ years, counts, steps })
    })
    if (data.status === 'ok' || data.status === 'degraded') return data
    throw new Error(data.message || 'unknown')
  } catch (e) {
    console.warn('[arima] 降级为 OLS:', e.message)
    return { status: 'fallback', holt_winters: [], arima: [], slope: 0 }
  }
}
