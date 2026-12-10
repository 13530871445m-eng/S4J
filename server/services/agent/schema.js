/**
 * server/services/agent/schema.js
 * Agent 持久化 schema：会话、消息、运行、事件、工具调用、确认、产物、Provider Profile。
 * 详见 documents/AGENT_UPGRADE_PLAN.md 第 5 节。
 */

export function initializeAgentSchema(db) {
  if (!db || typeof db.exec !== 'function') throw new TypeError('A SQLite database is required')
  db.exec(`
    CREATE TABLE IF NOT EXISTS agent_sessions (
      id                       TEXT PRIMARY KEY,
      user_id                  TEXT NOT NULL,
      title                    TEXT NOT NULL,
      status                   TEXT NOT NULL CHECK (status IN ('active','archived','deleted')),
      active_context_json      TEXT NOT NULL,
      provider_snapshot_json   TEXT NOT NULL,
      summary_text             TEXT NOT NULL,
      created_at               TEXT NOT NULL,
      updated_at               TEXT NOT NULL,
      last_accessed_at         TEXT NOT NULL,
      expires_at               TEXT NOT NULL,
      deleted_at               TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_messages (
      id              TEXT PRIMARY KEY,
      session_id      TEXT NOT NULL,
      sequence        INTEGER NOT NULL,
      role            TEXT NOT NULL CHECK (role IN ('user','assistant','plan_summary')),
      content_json    TEXT NOT NULL,
      token_count     INTEGER NOT NULL,
      created_at      TEXT NOT NULL,
      UNIQUE(session_id, sequence),
      FOREIGN KEY (session_id) REFERENCES agent_sessions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_runs (
      id                TEXT PRIMARY KEY,
      session_id        TEXT NOT NULL,
      user_message_id   TEXT NOT NULL,
      status            TEXT NOT NULL CHECK (status IN ('received','routing','planning','executing','verifying','completed','partial','failed','cancelled')),
      mode              TEXT NOT NULL CHECK (mode IN ('standard','deep','playbook')),
      playbook_id       TEXT,
      provider_id       TEXT NOT NULL,
      model_id          TEXT NOT NULL,
      budget_json       TEXT NOT NULL,
      usage_json        TEXT NOT NULL,
      trust_json        TEXT NOT NULL,
      error_code        TEXT,
      started_at        TEXT NOT NULL,
      completed_at      TEXT,
      cancelled_at      TEXT,
      FOREIGN KEY (session_id) REFERENCES agent_sessions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_run_events (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id          TEXT NOT NULL,
      sequence        INTEGER NOT NULL,
      event_type      TEXT NOT NULL,
      payload_json    TEXT NOT NULL,
      created_at      TEXT NOT NULL,
      UNIQUE(run_id, sequence),
      FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_tool_calls (
      id                    TEXT PRIMARY KEY,
      run_id                TEXT NOT NULL,
      sequence              INTEGER NOT NULL,
      tool_name             TEXT NOT NULL,
      tool_version          TEXT NOT NULL,
      status                TEXT NOT NULL,
      permission_key        TEXT NOT NULL,
      risk                  TEXT NOT NULL CHECK (risk IN ('read','compute','external','write','critical')),
      redacted_args_json    TEXT NOT NULL,
      input_hash            TEXT NOT NULL,
      output_summary_json   TEXT NOT NULL,
      evidence_refs_json    TEXT NOT NULL,
      artifact_ref          TEXT,
      confirmation_id       TEXT,
      elapsed_ms            INTEGER,
      started_at            TEXT NOT NULL,
      completed_at          TEXT,
      FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_confirmations (
      id              TEXT PRIMARY KEY,
      run_id          TEXT NOT NULL,
      tool_call_id    TEXT NOT NULL,
      user_id         TEXT NOT NULL,
      token_hash      TEXT NOT NULL,
      tool_name       TEXT NOT NULL DEFAULT '',
      input_hash      TEXT NOT NULL DEFAULT '',
      argument_summary TEXT NOT NULL DEFAULT '',
      impact_text     TEXT NOT NULL DEFAULT '',
      risk            TEXT NOT NULL DEFAULT 'write',
      args_json       TEXT NOT NULL DEFAULT '{}',
      status          TEXT NOT NULL CHECK (status IN ('pending','accepted','rejected','expired','consumed')),
      expires_at      TEXT NOT NULL,
      consumed_at     TEXT,
      created_at      TEXT NOT NULL,
      FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_artifacts (
      id              TEXT PRIMARY KEY,
      run_id          TEXT NOT NULL,
      kind            TEXT NOT NULL CHECK (kind IN ('report','chart-data','table','ui-payload')),
      mime_type       TEXT NOT NULL,
      storage_path    TEXT NOT NULL,
      sha256          TEXT NOT NULL,
      size_bytes      INTEGER NOT NULL,
      metadata_json   TEXT NOT NULL,
      created_at      TEXT NOT NULL,
      expires_at      TEXT NOT NULL,
      FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_provider_profiles (
      id                         TEXT PRIMARY KEY,
      name                       TEXT NOT NULL,
      provider_type              TEXT NOT NULL CHECK (provider_type IN ('openai-responses','openai-chat','openai-compatible','ollama','mock')),
      base_url                   TEXT NOT NULL,
      model                      TEXT NOT NULL,
      secret_ref                 TEXT NOT NULL,
      capability_overrides_json  TEXT NOT NULL,
      is_primary                 INTEGER NOT NULL CHECK (is_primary IN (0,1)),
      is_fallback                INTEGER NOT NULL CHECK (is_fallback IN (0,1)),
      enabled                    INTEGER NOT NULL CHECK (enabled IN (0,1)),
      created_at                 TEXT NOT NULL,
      updated_at                 TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_agent_sessions_user_updated ON agent_sessions(user_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_agent_messages_session_sequence ON agent_messages(session_id, sequence);
    CREATE INDEX IF NOT EXISTS idx_agent_runs_session_started ON agent_runs(session_id, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_agent_run_events_run_sequence ON agent_run_events(run_id, sequence);
    CREATE INDEX IF NOT EXISTS idx_agent_tool_calls_run_sequence ON agent_tool_calls(run_id, sequence);
    CREATE INDEX IF NOT EXISTS idx_agent_confirmations_run_status ON agent_confirmations(run_id, status);
    CREATE INDEX IF NOT EXISTS idx_agent_artifacts_run ON agent_artifacts(run_id, created_at);
  `)

  // 幂等迁移：为已存在的 agent_confirmations 表补充确认元数据列（Phase 4 受控操作）。
  const confirmColumns = db.prepare('PRAGMA table_info(agent_confirmations)').all().map((row) => row.name)
  const addColumn = (name, definition) => {
    if (!confirmColumns.includes(name)) {
      db.exec(`ALTER TABLE agent_confirmations ADD COLUMN ${name} ${definition}`)
    }
  }
  addColumn('tool_name', 'TEXT NOT NULL DEFAULT \'\'')
  addColumn('input_hash', 'TEXT NOT NULL DEFAULT \'\'')
  addColumn('argument_summary', 'TEXT NOT NULL DEFAULT \'\'')
  addColumn('impact_text', 'TEXT NOT NULL DEFAULT \'\'')
  addColumn('risk', 'TEXT NOT NULL DEFAULT \'write\'')
  addColumn('args_json', 'TEXT NOT NULL DEFAULT \'{}\'')
}
