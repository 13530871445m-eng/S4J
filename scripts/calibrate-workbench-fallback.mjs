import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { evaluateWorkbenchCalibration } from '../server/services/workbench/calibration.js'
import { buildWorkbenchFallbackBundle } from '../src/services/fallback/workbenchFallback.js'

const rootUrl = new URL('../', import.meta.url)
const projectRoot = fileURLToPath(rootUrl)

function parseArguments(argv) {
  const options = {}
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--database') options.databasePath = String(argv[++index] || '').trim()
    else throw new Error(`未知参数：${argument}`)
  }
  return options
}

function riskBucket(value) {
  const risk = String(value || '')
  if (/重大|较大|高/.test(risk)) return 'high'
  if (/一般|中/.test(risk)) return 'medium'
  return 'low'
}

function factorValues(result) {
  const evidence = result?.evidence || {}
  return [...(evidence.topDirectCauses || []), ...(evidence.topIndirectCauses || [])]
    .map((item) => String(item?.value || item?.label || '').trim())
    .filter(Boolean)
    .slice(0, 3)
}

function loadRealEvaluation(options = {}) {
  const databasePath = path.resolve(options.databasePath || process.env.S4J_DB_PATH || path.join(projectRoot, 'server', 'data', 's4j.sqlite'))
  const fixture = JSON.parse(readFileSync(new URL('server/fixtures/workbenchCalibrationCases.json', rootUrl), 'utf8'))
  const db = new DatabaseSync(databasePath)
  try {
    const accidents = new Map(db.prepare('SELECT external_id, payload FROM accidents').all().map((row) => [String(row.external_id), JSON.parse(row.payload)]))
    const parseCache = (cacheType, id) => {
      const row = db.prepare('SELECT result_json FROM analysis_cache WHERE cache_type = ? AND accident_id = ? ORDER BY updated_at DESC LIMIT 1').get(cacheType, id)
      return row ? JSON.parse(row.result_json) : null
    }
    const evaluatedCases = []
    const skipped = []
    for (const entry of fixture.cases) {
      const accident = accidents.get(String(entry.id))
      const trace = parseCache('trace_full', String(entry.id))
      const prediction = parseCache('forward_predict', String(entry.id))
      if (!accident || (!trace && !prediction)) {
        skipped.push(String(entry.id))
        continue
      }
      const fallbackBundle = buildWorkbenchFallbackBundle({
        id: String(accident.id),
        accidentName: accident.事故名称,
        accidentType: accident.事故类型,
        occurredAt: accident.时间 || accident.发生时间,
        riskLevel: accident.standardRisk?.label || accident.事故等级,
        deaths: accident.死亡人数,
        injuries: accident.受伤人数,
        equipment: accident.工艺设备
      })
      evaluatedCases.push({
        id: String(entry.id),
        reference: {
          riskLevel: riskBucket(trace?.riskAssessment?.riskLevel || prediction?.summary?.riskLevel),
          topFactors: factorValues(trace)
        },
        fallback: {
          accidentId: fallbackBundle.accident.id,
          riskLevel: riskBucket(fallbackBundle.analysis.riskLevel),
          topFactors: fallbackBundle.analysis.keyFactors,
          evidence: fallbackBundle.analysis.evidence,
          traceNodes: fallbackBundle.trace.graph.nodes
        }
      })
    }
    return {
      generatedAt: new Date().toISOString(),
      algorithmVersion: fixture.algorithmVersion,
      baseline: fixture.baseline,
      fixtureCaseCount: fixture.cases.length,
      skipped,
      evaluatedCases
    }
  } finally {
    db.close()
  }
}

export async function runCalibrationCli(argv = process.argv.slice(2), dependencies = {}) {
  const stdout = dependencies.stdout || ((text) => process.stdout.write(text))
  const stderr = dependencies.stderr || ((text) => process.stderr.write(text))
  try {
    const options = parseArguments(argv)
    const loaded = await (dependencies.loadEvaluation || loadRealEvaluation)(options)
    const result = evaluateWorkbenchCalibration(loaded.evaluatedCases)
    const payload = {
      generatedAt: loaded.generatedAt,
      algorithmVersion: loaded.algorithmVersion,
      baseline: loaded.baseline,
      fixtureCaseCount: loaded.fixtureCaseCount,
      skipped: loaded.skipped,
      ...result,
      failedExamples: loaded.evaluatedCases
        .filter((item) => item.reference.riskLevel !== item.fallback.riskLevel)
        .slice(0, 10)
    }
    stdout(`${JSON.stringify(payload, null, 2)}\n`)
    return result.qualified ? 0 : 1
  } catch (error) {
    stderr(`${JSON.stringify({ ok: false, message: error?.message || String(error) }, null, 2)}\n`)
    return 1
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) process.exitCode = await runCalibrationCli()

export { loadRealEvaluation, parseArguments }
