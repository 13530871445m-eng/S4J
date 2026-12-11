import { apiBlob, apiJson } from './apiClient.js'
import { waitWithSignal } from './requestControl.js'

const API_PREFIX = '/workbench'

function queryString(params = {}) {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== '' && value != null) search.set(key, String(value))
  })
  const result = search.toString()
  return result ? `?${result}` : ''
}

async function requestJson(path, options = {}) {
  return apiJson(`${API_PREFIX}${path}`, options)
}

export function fetchWorkbenchOverview(filters = {}, options = {}) {
  return requestJson(`/overview${queryString(filters)}`, { signal: options.signal })
}

export function fetchWorkbenchAccidents(query = {}, options = {}) {
  return requestJson(`/accidents${queryString(query)}`, { signal: options.signal })
}

export function fetchWorkbenchTrust(options = {}) {
  return requestJson('/trust', { signal: options.signal })
}

export function fetchTelemetryCapabilities(options = {}) {
  return requestJson('/telemetry/capabilities', { signal: options.signal })
}

export function fetchTelemetrySnapshot(query = {}, options = {}) {
  return requestJson(`/telemetry/snapshot${queryString(query)}`, { signal: options.signal })
}

export function fetchTelemetryHistory(query = {}, options = {}) {
  return requestJson(`/telemetry/history${queryString(query)}`, { signal: options.signal })
}

export function fetchWarningEvents(query = {}, options = {}) {
  return requestJson(`/warnings${queryString(query)}`, { signal: options.signal })
}

export function acknowledgeWarning(eventId, note = '', options = {}) {
  return requestJson(`/warnings/${encodeURIComponent(String(eventId))}/ack`, {
    method: 'POST',
    signal: options.signal,
    body: JSON.stringify({ note: String(note || '') })
  })
}

export function addWarningAction(eventId, action = {}, options = {}) {
  return requestJson(`/warnings/${encodeURIComponent(String(eventId))}/actions`, {
    method: 'POST',
    signal: options.signal,
    body: JSON.stringify(action || {})
  })
}

export function startWorkbenchAnalysis(accidentId, options = {}) {
  return requestJson('/analysis', {
    method: 'POST',
    signal: options.signal,
    body: JSON.stringify({ accidentId: String(accidentId) })
  })
}

export function fetchWorkbenchAnalysisStatus(accidentId, options = {}) {
  const revision = options.revision || ''
  return requestJson(`/analysis/${encodeURIComponent(String(accidentId))}/status${queryString({ revision })}`, { signal: options.signal })
}

export async function pollWorkbenchAnalysis(accidentId, options = {}) {
  const {
    signal,
    intervalMs = 800,
    onUpdate = () => {},
    maxAttempts = 300
  } = options
  if (signal?.aborted) return waitWithSignal(0, signal)

  let revision = ''
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const result = await fetchWorkbenchAnalysisStatus(accidentId, { signal, revision })
    if (result?.revision) revision = result.revision
    onUpdate(result)
    if (['ready', 'fallback', 'failed'].includes(result.status)) return result
    await waitWithSignal(intervalMs, signal)
  }
  throw new Error('深度校验等待超时。')
}

export async function downloadWorkbenchReport(payload, options = {}) {
  return apiBlob(`${API_PREFIX}/report/docx`, {
    method: 'POST',
    signal: options.signal,
    body: JSON.stringify(payload)
  })
}
