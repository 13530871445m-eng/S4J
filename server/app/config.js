import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertSafeDatabasePath, resolveDatabasePath } from '../security/dataPaths.js'

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function parseEnvFlag(value) {
  const normalized = String(value || '').trim().toLowerCase()
  return normalized === '1' || normalized === 'true'
}

export function isLocalMode(env = process.env) {
  return String(env?.S4J_LOCAL_MODE || '').trim().toLowerCase() === 'true'
}

export function isGnnResearchEnabled(env = process.env) {
  return parseEnvFlag(env?.S4J_ENABLE_GNN_RESEARCH)
}

export function isLegacyIndustrialAdaptersEnabled(env = process.env) {
  return parseEnvFlag(env?.S4J_ENABLE_LEGACY_INDUSTRIAL_ADAPTERS)
}

export function loadServerConfig(env = process.env) {
  const safeEnv = env || {}
  const localMode = isLocalMode(safeEnv)
  const requestedHost = String(safeEnv.S4J_HOST || '').trim()
  const dataDir = safeEnv.S4J_DATA_DIR
    ? path.resolve(safeEnv.S4J_DATA_DIR)
    : path.join(serverDir, 'data')
  const pythonCacheDir = path.join(dataDir, 'python-cache')
  return Object.freeze({
    serverDir,
    dataDir,
    port: Number(safeEnv.S4J_BACKEND_PORT || 3030),
    databasePath: assertSafeDatabasePath(resolveDatabasePath(safeEnv.S4J_DB_PATH, path.join(dataDir, 's4j.sqlite'))),
    workspaceSnapshotPath: safeEnv.S4J_WORKSPACE_SNAPSHOT_PATH
      ? path.resolve(safeEnv.S4J_WORKSPACE_SNAPSHOT_PATH)
      : path.join(serverDir, 'workspace', 'accidents.json'),
    gnnRunsDir: path.join(dataDir, 'gnn-runs'),
    agentArtifactDir: path.join(dataDir, 'agent-artifacts'),
    pythonCacheDir,
    huggingfaceCacheDir: path.join(pythonCacheDir, 'huggingface'),
    validationSnapshotRoot: safeEnv.S4J_VALIDATION_SNAPSHOT_ROOT
      ? path.resolve(safeEnv.S4J_VALIDATION_SNAPSHOT_ROOT)
      : path.join(serverDir, 'validation', 'snapshots'),
    validationWorkRoot: safeEnv.S4J_VALIDATION_WORK_ROOT
      ? path.resolve(safeEnv.S4J_VALIDATION_WORK_ROOT)
      : path.join(serverDir, 'validation', 'work'),
    validationReportRoot: safeEnv.S4J_VALIDATION_REPORT_ROOT
      ? path.resolve(safeEnv.S4J_VALIDATION_REPORT_ROOT)
      : path.join(serverDir, 'validation', 'reports'),
    analysisPrewarmLimit: Math.max(0, Number(safeEnv.S4J_ANALYSIS_PREWARM_LIMIT || 50)),
    gnnSourceDir: safeEnv.S4J_GNN_SOURCE_DIR || path.join(serverDir, '..', 'accimap_gnn'),
    agentEnabled: safeEnv.AGENT_ENABLED !== '0',
    enableGnnResearch: isGnnResearchEnabled(safeEnv),
    enableLegacyIndustrialAdapters: isLegacyIndustrialAdaptersEnabled(safeEnv),
    egressMode: String(safeEnv.S4J_EGRESS_MODE || '').trim() || 'cloud-redacted',
    localMode,
    host: localMode ? '127.0.0.1' : (requestedHost || '127.0.0.1'),
    serveStatic: parseEnvFlag(safeEnv.S4J_SERVE_STATIC) || String(safeEnv.S4J_MODE || '').trim().toLowerCase() === 'release',
    distDir: safeEnv.S4J_DIST_DIR ? path.resolve(safeEnv.S4J_DIST_DIR) : path.join(serverDir, '..', 'dist'),
    publicDir: path.join(serverDir, '..', 'public'),
    releaseMode: String(safeEnv.S4J_MODE || '').trim().toLowerCase() === 'release'
  })
}
