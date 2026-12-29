const STEPS = new Set(['scenario', 'telemetry', 'consequence', 'barriers', 'report'])

export function parseSpecialGasHash(hash = '') {
  const raw = String(hash || '').replace(/^#/, '')
  const [path, query = ''] = raw.split('?')
  if (path !== '/special-gas' && path !== 'special-gas') return null
  const params = new URLSearchParams(query)
  const step = STEPS.has(params.get('step')) ? params.get('step') : 'scenario'
  return { view: 'special-gas', step, runId: params.get('run') || '' }
}

export function buildSpecialGasHash({ step = 'scenario', runId = '' } = {}) {
  const params = new URLSearchParams()
  if (step && step !== 'scenario') params.set('step', step)
  if (runId) params.set('run', runId)
  const query = params.toString()
  return query ? `#/special-gas?${query}` : '#/special-gas'
}
