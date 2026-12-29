import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApplicationContext } from '../server/app/createContext.js'
import { SPECIAL_GAS_VALIDATION_CASES_24 } from '../shared/domain/specialGas/validationCases24.js'
import benchmarkManifest from '../server/domains/specialGas/validation/benchmark-manifest.json' with { type: 'json' }

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const handbookPath = path.join(rootDir, 'server', 'domains', 'specialGas', 'validation', 'handbook-v1.md')
const defaultFormalDb = path.join(rootDir, 'server', 'data', 's4j.sqlite')
const projectId = process.argv.includes('--project-id')
  ? process.argv[process.argv.indexOf('--project-id') + 1]
  : 'special-gas-cabinet-v1'

function handbookHash() {
  return createHash('sha256').update(readFileSync(handbookPath)).digest('hex')
}

function resolveDbPath(explicit) {
  const dbPath = explicit || process.env.S4J_DB_PATH
  if (!dbPath) {
    throw new Error('初始化验证库必须通过 --db 或 S4J_DB_PATH 指向独立测试库，禁止写入正式库。')
  }
  const resolved = path.resolve(dbPath)
  if (resolved === defaultFormalDb) {
    throw new Error('禁止对正式库 server/data/s4j.sqlite 执行验证初始化。')
  }
  return resolved
}

export function initSpecialGasValidation({ dbPath } = {}) {
  const resolvedDb = resolveDbPath(dbPath)
  const context = createApplicationContext({ databasePath: resolvedDb })
  try {
    const db = context.db
    const hash = handbookHash()
    const now = new Date().toISOString()
    db.prepare('INSERT OR REPLACE INTO special_gas_validation_projects (id, status, handbook_hash, manifest_json, created_at) VALUES (?, ?, ?, ?, ?)').run(
      projectId,
      'draft',
      hash,
      JSON.stringify(benchmarkManifest),
      now
    )
    db.prepare('DELETE FROM special_gas_validation_cases WHERE project_id = ?').run(projectId)
    const insert = db.prepare('INSERT INTO special_gas_validation_cases (project_id, case_id, material_id, scenario_json, reference_json, selection_order) VALUES (?, ?, ?, ?, ?, ?)')
    SPECIAL_GAS_VALIDATION_CASES_24.forEach((item, index) => {
      insert.run(projectId, item.caseId, item.materialId, JSON.stringify(item.scenario), JSON.stringify(item.reference), index + 1)
    })
    return { projectId, caseCount: SPECIAL_GAS_VALIDATION_CASES_24.length, handbookHash: hash, status: 'draft', databasePath: resolvedDb }
  } finally {
    context.close()
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const dbIndex = process.argv.indexOf('--db')
  const result = initSpecialGasValidation({ dbPath: dbIndex >= 0 ? process.argv[dbIndex + 1] : process.env.S4J_DB_PATH })
  console.log(JSON.stringify(result, null, 2))
}
