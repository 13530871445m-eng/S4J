import { apiFetch, apiJson } from './apiClient.js'
import { downloadBlob } from './requestControl.js'

const API_PREFIX = '/scenario'

async function requestJson(path, options = {}) {
  return apiJson(`${API_PREFIX}${path}`, options)
}

function getAttachmentFilename(contentDisposition) {
  const encodedMatch = contentDisposition?.match(/filename\*=UTF-8''([^;]+)/i)
  if (!encodedMatch) return '安全场景分析报告.docx'
  try {
    return decodeURIComponent(encodedMatch[1].trim())
  } catch {
    return '安全场景分析报告.docx'
  }
}

export function fetchScenarioCatalog() {
  return requestJson('/catalog')
}

export function evaluateScenarioTrace(payload) {
  return requestJson('/trace/evaluate', { method: 'POST', body: JSON.stringify(payload) })
}

export function evaluateScenarioWarning(payload) {
  return requestJson('/warning/evaluate', { method: 'POST', body: JSON.stringify(payload) })
}

export function evaluateScenarioBarrier(payload) {
  return requestJson('/barrier/evaluate', { method: 'POST', body: JSON.stringify(payload) })
}

export async function downloadScenarioReport(model) {
  const response = await apiFetch(`${API_PREFIX}/report/docx`, {
    method: 'POST',
    body: JSON.stringify(model)
  })
  const blob = await response.blob()
  downloadBlob(blob, getAttachmentFilename(response.headers.get('Content-Disposition')))
}
