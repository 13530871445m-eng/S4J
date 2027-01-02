/**
 * 启动隔离的合成演示工作台。
 *
 * 该入口只把后端指向独立的演示库和演示快照路径，绝不会读写默认正式运行库
 * （server/data/s4j.sqlite）或正式事故快照（server/workspace/accidents.json）。
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

import {
  inspectDemoDatabase,
  projectRoot,
  resolveDemoDbPath,
  resolveDemoSnapshotPath
} from './demo/seedDemoDatabase.mjs'

export function resolveDemoRuntimePaths(rootDir = projectRoot) {
  return {
    dbPath: resolveDemoDbPath({ rootDir }),
    snapshotPath: resolveDemoSnapshotPath({ rootDir }),
    workspaceDir: path.join(rootDir, 'server', 'data', 'demo-workspace'),
    dataDir: path.join(rootDir, 'server', 'data', 'demo-runtime'),
    devEntry: path.join(rootDir, 'scripts', 'dev-all.js')
  }
}

export function buildDemoEnv(baseEnv = process.env, rootDir = projectRoot) {
  const { dbPath, snapshotPath, workspaceDir, dataDir } = resolveDemoRuntimePaths(rootDir)
  return {
    ...baseEnv,
    S4J_LOCAL_MODE: 'true',
    S4J_DB_PATH: dbPath,
    S4J_WORKSPACE_SNAPSHOT_PATH: snapshotPath,
    S4J_DATA_DIR: dataDir,
    // 演示模式不读取正式工作区中的标注/补档草稿，也不向正式验证目录写入演示运行数据。
    S4J_GOLD_CASE_QUEUE_PATH: path.join(workspaceDir, 'gold-case-queue.json'),
    S4J_GOLD_CASE_LABELS_PATH: path.join(workspaceDir, 'gold-case-labels.json'),
    S4J_SOURCE_BACKED_DRAFTS_PATH: path.join(workspaceDir, 'source-backed-drafts.json'),
    S4J_VALIDATION_SNAPSHOT_ROOT: path.join(dataDir, 'validation-snapshots'),
    S4J_VALIDATION_WORK_ROOT: path.join(dataDir, 'validation-work'),
    S4J_VALIDATION_REPORT_ROOT: path.join(dataDir, 'validation-reports')
  }
}

export function assertDemoDatabaseReady({ rootDir = projectRoot } = {}) {
  const { dbPath } = resolveDemoRuntimePaths(rootDir)
  if (!existsSync(dbPath)) {
    throw new Error(`未找到合成演示库 ${dbPath}。请先运行 npm run demo:seed。`)
  }
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const state = inspectDemoDatabase(db)
    if (state.state === 'foreign') {
      throw new Error(`目标 ${dbPath} 不是纯合成演示库，拒绝以演示模式启动。`)
    }
    if (state.state === 'empty') {
      throw new Error(`合成演示库 ${dbPath} 为空。请先运行 npm run demo:seed。`)
    }
    return { dbPath, state: state.state, counts: state.counts }
  } finally {
    db.close()
  }
}

function main() {
  let readiness
  try {
    readiness = assertDemoDatabaseReady()
  } catch (error) {
    console.error(`[demo:start] ${error.message}`)
    process.exitCode = 1
    return
  }

  const { snapshotPath, devEntry } = resolveDemoRuntimePaths()
  mkdirSync(path.dirname(snapshotPath), { recursive: true })
  const env = buildDemoEnv(process.env)

  console.log('[demo:start] 使用独立合成演示库（不读写正式运行库与正式事故快照）')
  console.log(`  演示库：${readiness.dbPath}`)
  console.log(`  演示快照目标：${snapshotPath}`)
  console.log(`  演示记录：${readiness.counts.accidents} 条（全部为虚构合成数据）`)
  console.log('  启动后访问 http://127.0.0.1:5173；停止请按 Ctrl+C。')

  const child = spawn(process.execPath, [devEntry], {
    cwd: projectRoot,
    env,
    stdio: 'inherit',
    windowsHide: false
  })

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      if (!child.killed) child.kill(signal)
    })
  }

  child.on('error', (error) => {
    console.error(`[demo:start] 启动失败：${error.message}`)
    process.exit(1)
  })
  child.on('exit', (code, signal) => {
    process.exit(signal ? 0 : (code ?? 1))
  })
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main()
}
