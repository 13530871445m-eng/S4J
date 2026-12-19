export const AUTH_SCHEMA_VERSION = 1

const AUTH_V2_RECOVERY_COLUMNS = Object.freeze([
  'recovery_question',
  'recovery_answer_hash',
  'recovery_answer_salt',
  'recovery_answer_params'
])

export const AUTH_PERMISSIONS = Object.freeze([
  ['workbench.read', '查看工作台、事故数据和已发布验证报告'],
  ['monitor.read', '查看遥测快照、数据质量和预警事件'],
  ['warning.ack', '确认和标记预警事件'],
  ['warning.manage', '记录预警处置动作和审计信息'],
  ['analysis.run', '执行事故分析和安全场景计算'],
  ['report.export', '导出分析报告'],
  ['data.import', '导入事故数据'],
  ['data.edit', '修订单条事故档案、整改措施和分析记录'],
  ['data.clear', '清空事故和风险点数据'],
  ['model.manage', '维护模型和 AI 配置'],
  ['system.manage', '管理系统设置和依赖'],
  ['users.manage', '管理本机用户和角色'],
  ['validation.read', '查看验证项目和已发布报告'],
  ['validation.annotate', '提交验证标注和复核决定'],
  ['validation.run', '冻结数据并执行验证'],
  ['validation.release', '发布验证状态'],
  ['audit.read', '查看脱敏审计日志'],
  ['agent.use', '使用安全分析 Agent'],
  ['special_gas.operate', '记录特气应急建议操作']
])

export const AUTH_ROLES = Object.freeze([
  ['admin', '管理员'],
  ['analyst', '分析员'],
  ['reviewer', '复核人员'],
  ['viewer', '访客']
])

const ROLE_PERMISSION_KEYS = Object.freeze({
  admin: AUTH_PERMISSIONS.map(([key]) => key),
  analyst: ['workbench.read', 'analysis.run', 'report.export', 'data.import', 'data.edit', 'validation.read', 'monitor.read', 'warning.ack', 'warning.manage', 'agent.use', 'special_gas.operate'],
  reviewer: ['workbench.read', 'analysis.run', 'report.export', 'validation.read', 'validation.annotate', 'monitor.read', 'warning.ack', 'agent.use'],
  viewer: ['workbench.read', 'validation.read', 'monitor.read']
})

function createBaseTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      is_system INTEGER NOT NULL DEFAULT 1 CHECK (is_system IN (0, 1))
    );

    CREATE TABLE IF NOT EXISTS permissions (
      permission_key TEXT PRIMARY KEY,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id TEXT NOT NULL,
      permission_key TEXT NOT NULL,
      PRIMARY KEY (role_id, permission_key),
      FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
      FOREIGN KEY (permission_key) REFERENCES permissions(permission_key) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      password_params TEXT NOT NULL,
      role_id TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0, 1)),
      password_changed_at TEXT,
      last_login_at TEXT,
      recovery_question TEXT NOT NULL DEFAULT '',
      recovery_answer_hash TEXT NOT NULL DEFAULT '',
      recovery_answer_salt TEXT NOT NULL DEFAULT '',
      recovery_answer_params TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (role_id) REFERENCES roles(id)
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      csrf_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      user_agent TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT,
      username_snapshot TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT '',
      target_id TEXT NOT NULL DEFAULT '',
      outcome TEXT NOT NULL CHECK (outcome IN ('success', 'denied', 'failed')),
      request_id TEXT NOT NULL DEFAULT '',
      detail_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at, revoked_at);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_logs(user_id, created_at DESC);
  `)
}

function seedRolesAndPermissions(db) {
  const insertRole = db.prepare('INSERT OR IGNORE INTO roles (id, label, is_system) VALUES (?, ?, 1)')
  const insertPermission = db.prepare('INSERT OR IGNORE INTO permissions (permission_key, description) VALUES (?, ?)')
  const insertRolePermission = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_key) VALUES (?, ?)')

  for (const role of AUTH_ROLES) insertRole.run(...role)
  for (const permission of AUTH_PERMISSIONS) insertPermission.run(...permission)
  for (const [roleId, permissionKeys] of Object.entries(ROLE_PERMISSION_KEYS)) {
    for (const permissionKey of permissionKeys) insertRolePermission.run(roleId, permissionKey)
  }
}

// SQLite lacks column-level CREATE IF NOT EXISTS, so v1 databases that were
// created before the recovery columns existed must be migrated explicitly.
function migrateRecoveryColumns(db) {
  const columns = db.prepare("PRAGMA table_info(users)").all().map((row) => row.name)
  const missing = AUTH_V2_RECOVERY_COLUMNS.filter((name) => !columns.includes(name))
  if (missing.length === 0) return
  db.exec('ALTER TABLE users ADD COLUMN recovery_question TEXT NOT NULL DEFAULT \'\'')
  db.exec('ALTER TABLE users ADD COLUMN recovery_answer_hash TEXT NOT NULL DEFAULT \'\'')
  db.exec('ALTER TABLE users ADD COLUMN recovery_answer_salt TEXT NOT NULL DEFAULT \'\'')
  db.exec('ALTER TABLE users ADD COLUMN recovery_answer_params TEXT NOT NULL DEFAULT \'\'')
}

export function initializeAuthSchema(db, { now = () => new Date().toISOString() } = {}) {
  if (!db || typeof db.exec !== 'function') throw new TypeError('A SQLite database is required')
  db.exec('PRAGMA foreign_keys = ON')
  createBaseTables(db)
  migrateRecoveryColumns(db)

  const appliedVersions = []
  const existing = db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get(AUTH_SCHEMA_VERSION)
  if (existing) {
    // Keep the fixed role matrix forward-compatible when a v1 database gains
    // new operational permissions without changing the schema shape.
    seedRolesAndPermissions(db)
    return { appliedVersions }
  }

  db.exec('BEGIN IMMEDIATE')
  try {
    seedRolesAndPermissions(db)
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
      .run(AUTH_SCHEMA_VERSION, 'local-auth-rbac', now())
    db.exec('COMMIT')
    appliedVersions.push(AUTH_SCHEMA_VERSION)
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  return { appliedVersions }
}

export { ROLE_PERMISSION_KEYS }
