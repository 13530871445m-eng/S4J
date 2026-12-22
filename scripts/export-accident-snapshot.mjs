import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { assertSafeDatabasePath } from '../server/security/dataPaths.js'
import {
  SNAPSHOT_EXPORT_CONFIRM,
  exportRuntimeAccidentsToSnapshot
} from '../server/services/workbench/accidentSnapshotExport.js'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function parseArgs(argv) {
  const confirmIndex = argv.indexOf('--confirm')
  const outIndex = argv.indexOf('--out')
  return {
    confirm: confirmIndex >= 0 ? argv[confirmIndex + 1] : '',
    outPath: outIndex >= 0 && argv[outIndex + 1] ? path.resolve(argv[outIndex + 1]) : null
  }
}

export function readRuntimeAccidents(databasePath) {
  const db = new DatabaseSync(databasePath, { readOnly: true })
  try {
    return db.prepare('SELECT payload FROM accidents ORDER BY imported_at ASC, external_id ASC')
      .all()
      .map((row) => JSON.parse(row.payload))
  } finally {
    db.close()
  }
}

export function exportAccidentSnapshotFromDatabase({
  databasePath,
  targetPath,
  confirm
} = {}) {
  const accidents = readRuntimeAccidents(databasePath)
  return exportRuntimeAccidentsToSnapshot({
    accidents,
    targetPath,
    sourceName: 'runtime-export',
    confirm
  })
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const args = parseArgs(process.argv.slice(2))
  const databasePath = assertSafeDatabasePath(
    process.env.S4J_DB_PATH
      ? path.resolve(process.env.S4J_DB_PATH)
      : path.join(projectRoot, 'server', 'data', 's4j.sqlite')
  )
  if (!existsSync(databasePath)) {
    throw new Error(`Runtime database not found: ${databasePath}`)
  }
  const targetPath = args.outPath
    || (process.env.S4J_WORKSPACE_SNAPSHOT_PATH
      ? path.resolve(process.env.S4J_WORKSPACE_SNAPSHOT_PATH)
      : path.join(projectRoot, 'server', 'workspace', 'accidents.json'))
  const result = exportAccidentSnapshotFromDatabase({
    databasePath,
    targetPath,
    confirm: args.confirm
  })
  console.log(JSON.stringify({
    ...result,
    targetPath: path.relative(projectRoot, result.targetPath),
    backupPath: result.backupPath ? path.relative(projectRoot, result.backupPath) : null
  }, null, 2))
  console.log(`Confirm token is ${SNAPSHOT_EXPORT_CONFIRM}. After export, run npm.cmd run data:sync.`)
}
