import { validateTelemetrySnapshot } from './telemetry/contract.js'

const SEVERITY_RANK = Object.freeze({
  'data-quality': 0,
  warning: 1,
  alarm: 2
})

function resolveNow(now) {
  const value = typeof now === 'function' ? now() : now
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'number' || (typeof value === 'string' && value.trim())) {
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) return date.toISOString()
  }
  return new Date().toISOString()
}

function uniqueSorted(values = []) {
  return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))].sort()
}

function eventKey(providerId, signalIds, ruleId) {
  return `${providerId}|${uniqueSorted(signalIds).join(',')}|${ruleId}`
}

function signalIdsOf(event) {
  if (Array.isArray(event?.signalIds)) return uniqueSorted(event.signalIds)
  return uniqueSorted((event?.snapshot?.signals || []).map((signal) => signal.id))
}

function normalizePreviousEvent(event) {
  const signalIds = signalIdsOf(event)
  const providerId = String(event?.providerId || event?.snapshot?.providerId || '')
  const ruleId = String(event?.ruleId || 'threshold')
  const canonicalKey = eventKey(providerId, signalIds, ruleId)
  const storedEventKey = String(event?.eventKey || canonicalKey)
  return {
    ...event,
    eventKey: canonicalKey,
    storedEventKey,
    providerId,
    ruleId,
    signalIds,
    state: event?.state || 'active',
    severity: event?.severity || 'warning'
  }
}

function severityForSignals(signals) {
  return signals.some((signal) => signal.status === 'alarm') ? 'alarm' : 'warning'
}

function higherSeverity(left, right) {
  return (SEVERITY_RANK[right] || 0) > (SEVERITY_RANK[left] || 0) ? right : left
}

function candidateCauseNumber(node) {
  const explicit = Number(node?.causeNum)
  if (Number.isFinite(explicit)) return explicit
  const match = String(node?.id || '').match(/^accimap:(\d+)$/)
  return match ? Number(match[1]) : null
}

function compareAccidentIds(left, right) {
  const leftId = String(left?.id ?? '')
  const rightId = String(right?.id ?? '')
  const leftNumber = Number(leftId)
  const rightNumber = Number(rightId)
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber) && leftNumber !== rightNumber) return leftNumber - rightNumber
  return leftId.localeCompare(rightId, 'zh-Hans-CN', { numeric: true })
}

function enrichCandidateNodes(nodes, accidents = []) {
  const source = Array.isArray(accidents) ? accidents : []
  return (Array.isArray(nodes) ? nodes : []).map((node) => {
    const causeNum = candidateCauseNumber(node)
    const matches = source
      .filter((accident) => Array.isArray(accident?.accimapCauses)
        && accident.accimapCauses.some((value) => Number(value) === causeNum))
      .sort(compareAccidentIds)
      .slice(0, 8)
    return {
      ...node,
      caseIds: matches.map((accident) => String(accident.id)),
      caseSummaries: matches.map((accident) => ({
        id: String(accident.id),
        accidentName: String(accident['事故名称'] || '未命名事故'),
        accidentType: String(accident['事故类型'] || '未分类')
      }))
    }
  })
}

function buildEvent(snapshot, { providerId, ruleId, signalIds, severity, timestamp, previous, accidents }) {
  const previousFirstSeen = previous?.firstSeenAt || timestamp
  const enrichedSignals = snapshot.signals.map((signal) => ({
    ...signal,
    candidateNodes: enrichCandidateNodes(signal?.candidateNodes, accidents)
  }))
  const candidateNodes = enrichedSignals.flatMap((signal) => signal.candidateNodes)
  const eventSnapshot = { ...snapshot, signals: enrichedSignals, candidateNodes }
  return {
    ...(previous || {}),
    eventKey: eventKey(providerId, signalIds, ruleId),
    providerId,
    ruleId,
    signalIds: uniqueSorted(signalIds),
    severity,
    state: 'active',
    sourceType: snapshot.sourceType,
    quality: snapshot.quality,
    firstSeenAt: previousFirstSeen,
    lastSeenAt: timestamp,
    recoveredAt: null,
    candidateNodes: candidateNodes.length > 0 ? candidateNodes : (previous?.candidateNodes || []),
    snapshot: eventSnapshot
  }
}

function recoverEvent(event, timestamp) {
  return {
    ...event,
    state: 'recovered',
    lastSeenAt: timestamp,
    recoveredAt: timestamp
  }
}

/**
 * Evaluate one validated snapshot without touching persistence. The returned
 * event list is deliberately stateful so callers can persist it atomically.
 */
export function evaluateWarningEvents(snapshot, { previousEvents = [], now = Date.now, accidents = [] } = {}) {
  const normalizedSnapshot = validateTelemetrySnapshot(snapshot)
  const timestamp = resolveNow(now)
  const previous = (Array.isArray(previousEvents) ? previousEvents : []).map(normalizePreviousEvent)
  const eventMap = new Map(previous.map((event) => [event.eventKey, event]))
  const transitions = []
  const consumed = new Set()
  const providerId = String(normalizedSnapshot.providerId)
  const thresholdPrevious = previous.filter((event) => event.state === 'active' && event.ruleId === 'threshold' && event.providerId === providerId)
  const qualityPrevious = previous.filter((event) => event.state === 'active' && event.ruleId === 'data-quality' && event.providerId === providerId)
  const thresholdSignals = normalizedSnapshot.signals.filter((signal) => signal.status === 'warning' || signal.status === 'alarm')
  const dataQualitySignals = normalizedSnapshot.signals.filter((signal) => signal.status === 'unknown' || signal.quality === 'invalid')
  const hasDataQualityIssue = normalizedSnapshot.quality === 'stale'
    || normalizedSnapshot.quality === 'invalid'
    || dataQualitySignals.length > 0

  if (thresholdSignals.length > 0) {
    const signalIds = uniqueSorted([
      ...thresholdSignals.map((signal) => signal.id),
      ...thresholdPrevious.flatMap((event) => event.signalIds)
    ])
    const previousEvent = thresholdPrevious[0] || null
    const severity = higherSeverity(
      severityForSignals(thresholdSignals),
      previousEvent?.severity || 'warning'
    )
    const next = buildEvent(normalizedSnapshot, {
      providerId,
      ruleId: 'threshold',
      signalIds,
      severity,
      timestamp,
      previous: previousEvent,
      accidents
    })
    for (const event of thresholdPrevious) {
      consumed.add(event.eventKey)
      eventMap.delete(event.eventKey)
    }
    eventMap.set(next.eventKey, next)
    transitions.push({
      type: previousEvent ? (SEVERITY_RANK[severity] > SEVERITY_RANK[previousEvent.severity] ? 'escalated' : 'updated') : 'opened',
      eventKey: next.eventKey,
      severity,
      previousSeverity: previousEvent?.severity || null
    })
  } else if (!hasDataQualityIssue) {
    for (const event of thresholdPrevious) {
      consumed.add(event.eventKey)
      const recovered = recoverEvent(event, timestamp)
      eventMap.set(event.eventKey, recovered)
      transitions.push({ type: 'recovered', eventKey: event.eventKey, severity: event.severity })
    }
  }

  if (hasDataQualityIssue) {
    const signalIds = uniqueSorted(dataQualitySignals.map((signal) => signal.id))
    if (signalIds.length === 0) signalIds.push('snapshot')
    const previousEvent = qualityPrevious[0] || null
    const next = buildEvent(normalizedSnapshot, {
      providerId,
      ruleId: 'data-quality',
      signalIds,
      severity: 'data-quality',
      timestamp,
      previous: previousEvent,
      accidents
    })
    for (const event of qualityPrevious) {
      consumed.add(event.eventKey)
      eventMap.delete(event.eventKey)
    }
    eventMap.set(next.eventKey, next)
    transitions.push({ type: previousEvent ? 'updated' : 'opened', eventKey: next.eventKey, severity: 'data-quality' })
  } else {
    for (const event of qualityPrevious) {
      consumed.add(event.eventKey)
      eventMap.set(event.eventKey, recoverEvent(event, timestamp))
      transitions.push({ type: 'recovered', eventKey: event.eventKey, severity: event.severity })
    }
  }

  // A stale/invalid snapshot must not falsely recover a threshold event.
  // Other active event families can safely recover when their signal is absent.
  for (const event of previous) {
    if (consumed.has(event.eventKey) || event.state !== 'active' || event.providerId !== providerId) continue
    if (hasDataQualityIssue && event.ruleId === 'threshold') continue
    if (!eventMap.has(event.eventKey)) {
      eventMap.set(event.eventKey, recoverEvent(event, timestamp))
      transitions.push({ type: 'recovered', eventKey: event.eventKey, severity: event.severity })
    }
  }

  const events = [...eventMap.values()]
  for (const event of previous) {
    if (event.storedEventKey && event.storedEventKey !== event.eventKey) {
      events.push(recoverEvent({ ...event, eventKey: event.storedEventKey }, timestamp))
      transitions.push({ type: 'recovered', eventKey: event.storedEventKey, severity: event.severity, reason: 'stale-event-key' })
    }
  }

  return {
    events,
    transitions
  }
}
