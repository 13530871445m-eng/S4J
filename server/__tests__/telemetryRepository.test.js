import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import {
  acknowledgeWarning,
  addWarningAction,
  initializeTelemetrySchema,
  saveTelemetrySnapshot,
  saveWarningEvent,
  listTelemetryHistory,
  listWarningEvents,
  listWarningActions
} from '../services/workbench/telemetryRepository.js'

function snapshotAt(timestamp, sourceType = 'replay') {
  return {
    providerId: 'replay-provider',
    sourceType,
    timestamp,
    quality: 'good',
    signals: [{ id: 'pressure', name: '关键设备压力', value: 1.9, unit: 'MPa', status: 'warning' }]
  }
}

describe('telemetry repository', () => {
  it('initializes telemetry tables and round-trips chronological snapshots', () => {
    const db = new DatabaseSync(':memory:')
    initializeTelemetrySchema(db)

    const laterId = saveTelemetrySnapshot(db, snapshotAt('2026-07-15T00:00:02.000Z'))
    const earlierId = saveTelemetrySnapshot(db, snapshotAt('2026-07-15T00:00:01.000Z'))

    expect(laterId).toBeGreaterThan(0)
    expect(earlierId).toBeGreaterThan(laterId)
    expect(listTelemetryHistory(db, { providerId: 'replay-provider' }).map((item) => item.timestamp))
      .toEqual(['2026-07-15T00:00:01.000Z', '2026-07-15T00:00:02.000Z'])
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'warning_actions'").get()).toBeTruthy()
    db.close()
  })

  it('records acknowledgment and follow-up action audit fields', () => {
    const db = new DatabaseSync(':memory:')
    initializeTelemetrySchema(db)
    const event = saveWarningEvent(db, {
      eventKey: 'replay-provider|pressure|threshold',
      providerId: 'replay-provider',
      ruleId: 'threshold',
      signalIds: ['pressure'],
      severity: 'warning',
      state: 'active',
      firstSeenAt: '2026-07-15T00:00:00.000Z',
      lastSeenAt: '2026-07-15T00:00:00.000Z',
      snapshot: snapshotAt('2026-07-15T00:00:00.000Z')
    })

    const acknowledged = acknowledgeWarning(db, event.id, 'operator-1', '已通知现场巡检')
    const action = addWarningAction(db, event.id, {
      actorId: 'operator-2',
      type: 'inspection',
      note: '复核压力变送器'
    })

    expect(acknowledged).toMatchObject({ id: event.id, acknowledgedBy: 'operator-1', state: 'active' })
    expect(action).toMatchObject({ eventId: event.id, actorId: 'operator-2', actionType: 'inspection', note: '复核压力变送器' })
    expect(db.prepare('SELECT COUNT(*) AS count FROM warning_actions WHERE event_id = ?').get(event.id).count).toBe(2)
    db.close()
  })

  it('does not re-run CREATE TABLE DDL on CRUD operations after schema initialization', () => {
    const db = new DatabaseSync(':memory:')
    initializeTelemetrySchema(db)
    const origExec = db.exec.bind(db)
    let ddlCalls = 0
    db.exec = (sql) => {
      if (/CREATE\s+(TABLE|INDEX)/i.test(String(sql))) ddlCalls += 1
      return origExec(sql)
    }

    saveTelemetrySnapshot(db, snapshotAt('2026-07-15T00:00:01.000Z'))
    listTelemetryHistory(db, { providerId: 'replay-provider' })
    const event = saveWarningEvent(db, {
      eventKey: 'replay-provider|no-ddl',
      providerId: 'replay-provider',
      ruleId: 'threshold',
      signalIds: ['pressure'],
      severity: 'warning',
      state: 'active',
      firstSeenAt: '2026-07-15T00:00:00.000Z',
      lastSeenAt: '2026-07-15T00:00:00.000Z',
      snapshot: snapshotAt('2026-07-15T00:00:00.000Z')
    })
    listWarningEvents(db, { providerId: 'replay-provider' })
    acknowledgeWarning(db, event.id, 'operator-1', 'ok')
    addWarningAction(db, event.id, { actorId: 'operator-1', type: 'note', note: 'checked' })
    listWarningActions(db, event.id)

    expect(ddlCalls).toBe(0)
    db.close()
  })
})
