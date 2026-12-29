import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildBlindPacket } from '../server/domains/specialGas/validation/blindPacket.js'
import benchmarkManifest from '../server/domains/specialGas/validation/benchmark-manifest.json' with { type: 'json' }
import { SPECIAL_GAS_VALIDATION_CASES_24 } from '../shared/domain/specialGas/validationCases24.js'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const roundIndex = process.argv.indexOf('--round')
const roundKey = roundIndex >= 0 ? process.argv[roundIndex + 1] : 'round-a'
const seed = roundKey === 'round-b' ? 20260715 : 20260714
const outDir = path.join(rootDir, 'tmp', 'special-gas-blind')

const packet = buildBlindPacket({
  ...benchmarkManifest,
  cases: SPECIAL_GAS_VALIDATION_CASES_24.map(({ caseId, materialId, scenarioType, scenario }) => ({ caseId, materialId, scenarioType, scenario }))
}, { roundKey, seed })

mkdirSync(outDir, { recursive: true })
const target = path.join(outDir, `${roundKey}.json`)
const body = `${JSON.stringify(packet, null, 2)}\n`
writeFileSync(target, body, 'utf8')
console.log(JSON.stringify({
  roundKey,
  path: path.relative(rootDir, target),
  caseCount: packet.cases.length,
  fileHash: createHash('sha256').update(body).digest('hex'),
  handbookHash: createHash('sha256').update(readFileSync(path.join(rootDir, 'server/domains/specialGas/validation/handbook-v1.md'))).digest('hex')
}, null, 2))
