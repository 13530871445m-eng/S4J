function numeric(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

export function tradeoffRankKey(item) {
  const rawTrip = item?.tripTimeSeconds
  const trip = rawTrip !== null && rawTrip !== undefined && Number.isFinite(Number(rawTrip)) ? Number(rawTrip) : null
  const missed = item?.missedTrip ? 1 : 0
  const delay = trip === null ? Number.POSITIVE_INFINITY : numeric(item?.shutdownDelayScore ?? trip, trip)
  const combined = Number((numeric(item?.spuriousTripScore) + numeric(item?.pfdScore)).toFixed(9))
  return [trip === null ? 1 : 0, missed, delay, combined, numeric(item?.pfdScore), numeric(item?.spuriousTripScore)]
}

export function compareTradeoffCandidates(left, right) {
  const first = tradeoffRankKey(left)
  const second = tradeoffRankKey(right)
  for (let index = 0; index < first.length; index += 1) {
    if (first[index] !== second[index]) return first[index] - second[index]
  }
  return 0
}

export function rankTradeoffCandidates(candidates = []) {
  return [...(Array.isArray(candidates) ? candidates : [])].sort(compareTradeoffCandidates)
}

export function mergeTradeoffScans(previous, incoming) {
  if (!previous?.candidates?.length) {
    const candidates = Array.isArray(incoming?.candidates) ? [...incoming.candidates] : []
    return {
      ...(incoming || {}),
      candidates,
      recommended: incoming?.recommended || rankTradeoffCandidates(candidates)[0] || null
    }
  }
  const rows = new Map(previous.candidates.map((item) => [`${item.voting}|${item.detectorLocation}`, item]))
  for (const item of incoming?.candidates || []) rows.set(`${item.voting}|${item.detectorLocation}`, item)
  const candidates = [...rows.values()]
  const ranked = rankTradeoffCandidates(candidates)
  return {
    ...previous,
    ...incoming,
    candidates,
    recommended: ranked[0] || previous.recommended || incoming?.recommended || null,
    rescanCount: (Number(previous.rescanCount) || 0) + 1
  }
}
