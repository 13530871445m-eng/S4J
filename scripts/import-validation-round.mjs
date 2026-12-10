import { readFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

import { initializeAuthSchema } from '../server/auth/schema.js'
import { importAnnotationRound } from '../server/validation/annotationRepository.js'
import { initializeValidationSchema } from '../server/validation/schema.js'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '..')

function parseArguments(argv) {
  const options = { projectId: '', round: '', file: '' }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--project-id') options.projectId = String(argv[++index] || '').trim()
    else if (argument === '--round') options.round = String(argv[++index] || '').trim().toLowerCase()
    else if (argument === '--file') options.file = String(argv[++index] || '').trim()
    else throw new Error(`未知参数：${argument}`)
  }
  if (!/^[a-z0-9][a-z0-9._-]{2,80}$/i.test(options.projectId)) throw new Error('必须提供有效的 --project-id。')
  if (!['a', 'b'].includes(options.round)) throw new Error('--round 必须为 a 或 b。')
  return options
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  const databasePath = path.resolve(process.env.S4J_DB_PATH || path.join(projectRoot, 'server', 'data', 's4j.sqlite'))
  const defaultPath = path.join(
    projectRoot,
    'server',
    'validation',
    'work',
    options.projectId,
    `round-${options.round}-output.jsonl`
  )
  const filePath = path.resolve(options.file || defaultPath)
  const buffer = await readFile(filePath)
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    throw new Error('标注文件必须为 UTF-8 且不带 BOM。')
  }
  const jsonl = buffer.toString('utf8')
  if (jsonl.includes('\uFFFD')) throw new Error('标注文件包含无法解码的字符。')
  const db = new DatabaseSync(databasePath)
  try {
    initializeAuthSchema(db)
    initializeValidationSchema(db)
    const result = importAnnotationRound(db, options.projectId, options.round, jsonl)
    process.stdout.write(`${JSON.stringify({
      ok: true,
      projectId: options.projectId,
      round: options.round,
      filePath,
      ...result
    }, null, 2)}\n`)
  } finally {
    db.close()
  }
}

main().catch((error) => {
  process.stderr.write(`导入验证标注失败：${error.message}\n`)
  process.exitCode = 1
})
