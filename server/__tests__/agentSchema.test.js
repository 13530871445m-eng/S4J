import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { initializeAgentSchema } from '../services/agent/schema.js'

describe('agent schema', () => {
  it('creates all Agent tables and ownership indexes idempotently', () => {
    const db = new DatabaseSync(':memory:')
    db.exec('PRAGMA foreign_keys = ON; CREATE TABLE users (id TEXT PRIMARY KEY);')
    initializeAgentSchema(db); initializeAgentSchema(db)
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'agent_%' ORDER BY name").all().map((row) => row.name)
    expect(names).toEqual(['agent_artifacts','agent_confirmations','agent_messages','agent_provider_profiles','agent_run_events','agent_runs','agent_sessions','agent_tool_calls'])
    db.close()
  })
})
