import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApplicationContext } from '../server/app/createContext.js'

const fileIndex = process.argv.indexOf('--file')
const roundIndex = process.argv.indexOf('--round')
const projectIndex = process.argv.indexOf('--project-id')
if (fileIndex < 0 || roundIndex < 0) {
  console.error('用法: node scripts/import-special-gas-round.mjs --round round-a|round-b --file <path>')
  process.exit(1)
}

const filePath = path.resolve(process.argv[fileIndex + 1])
const roundKey = process.argv[roundIndex + 1]
const projectId = projectIndex >= 0 ? process.argv[projectIndex + 1] : 'special-gas-cabinet-v1'
const raw = readFileSync(filePath)
const payload = JSON.parse(raw.toString('utf8'))
const rows = Array.isArray(payload) ? payload : payload.cases || payload.annotations || []
if (rows.length !== 24) {
  console.error(`盲标文件必须包含 24 例，当前 ${rows.length}`)
  process.exit(1)
}

const handbookPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'server/domains/specialGas/validation/handbook-v1.md')
const handbookHash = createHash('sha256').update(readFileSync(handbookPath)).digest('hex')
const fileHash = createHash('sha256').update(raw).digest('hex')
if (!process.env.S4J_DB_PATH) {
  console.error('导入盲标必须设置 S4J_DB_PATH 指向独立测试库。')
  process.exit(1)
}
const context = createApplicationContext({ databasePath: process.env.S4J_DB_PATH })
try {
  context.db.prepare(`
    INSERT INTO special_gas_annotation_rounds (id, project_id, round_key, status, handbook_hash, file_hash, payload_json, imported_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(project_id, round_key) DO UPDATE SET
      status = excluded.status,
      handbook_hash = excluded.handbook_hash,
      file_hash = excluded.file_hash,
      payload_json = excluded.payload_json,
      imported_at = excluded.imported_at
  `).run(randomUUID(), projectId, roundKey, 'complete', handbookHash, fileHash, JSON.stringify(rows), new Date().toISOString())
  console.log(JSON.stringify({ projectId, roundKey, caseCount: rows.length, fileHash, handbookHash }, null, 2))
} finally {
  context.close()
}
