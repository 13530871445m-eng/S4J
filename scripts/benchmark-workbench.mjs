import os from 'node:os'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { buildAccidentList, buildOverview, WORKBENCH_ALGORITHM_VERSION } from '../server/services/workbench/overview.js'
import { createWorkbenchCache } from '../server/services/workbench/cache.js'

const iterations = Math.max(10, Number(process.env.S4J_BENCH_ITERATIONS) || 100)
const httpBaseUrl = process.argv.find((arg) => arg.startsWith('--base-url='))?.slice('--base-url='.length) || ''
const db = new DatabaseSync(fileURLToPath(new URL('../server/data/s4j.sqlite', import.meta.url)))
const accidents = db.prepare('SELECT payload FROM accidents ORDER BY external_id').all().map((row) => JSON.parse(row.payload))
const signatureRow = db.prepare("SELECT COUNT(*) count, COALESCE(MAX(imported_at), '') maxImportedAt FROM accidents").get()
const datasetSignature = `${signatureRow.count}:${signatureRow.maxImportedAt}`
const cache = createWorkbenchCache({ db })

function percentile(values, ratio) {
  const sorted = [...values].sort((left, right) => left - right)
  return Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * ratio))].toFixed(3))
}

function time(operation, count = iterations) {
  const values = []
  let result
  for (let index = 0; index < count; index += 1) {
    const startedAt = performance.now()
    result = operation()
    values.push(performance.now() - startedAt)
  }
  return { result, p50Ms: percentile(values, 0.5), p95Ms: percentile(values, 0.95), maxMs: Number(Math.max(...values).toFixed(3)) }
}

const overviewColdStartedAt = performance.now()
const coldOverview = buildOverview(accidents, {}, { datasetSignature, algorithmVersion: WORKBENCH_ALGORITHM_VERSION })
const overviewColdMs = Number((performance.now() - overviewColdStartedAt).toFixed(3))
const overviewWarm = time(() => buildOverview(accidents, {}, { datasetSignature, algorithmVersion: WORKBENCH_ALGORITHM_VERSION }))
const listWarm = time(() => buildAccidentList(accidents, { accidentType: coldOverview.groups[0]?.accidentType, limit: 50 }, { datasetSignature, algorithmVersion: WORKBENCH_ALGORITHM_VERSION }))

const cacheInput = {
  cacheType: 'workbench_overview',
  scopeKey: 'benchmark:overview',
  datasetSignature,
  algorithmVersion: WORKBENCH_ALGORITHM_VERSION
}
cache.set({ ...cacheInput, result: coldOverview })
const cacheRead = time(() => cache.get(cacheInput))

async function httpBenchmark() {
  if (!httpBaseUrl) return null
  const timings = { overview: [], list: [] }
  let cacheHits = 0
  for (let index = 0; index < Math.min(iterations, 50); index += 1) {
    let startedAt = performance.now()
    const overview = await fetch(`${httpBaseUrl}/api/workbench/overview`).then((response) => response.json())
    timings.overview.push(performance.now() - startedAt)
    if (overview.meta?.cacheHit) cacheHits += 1
    startedAt = performance.now()
    await fetch(`${httpBaseUrl}/api/workbench/accidents?accidentType=${encodeURIComponent(overview.groups?.[0]?.accidentType || '')}&limit=50`).then((response) => response.json())
    timings.list.push(performance.now() - startedAt)
  }
  return {
    overviewP50Ms: percentile(timings.overview, 0.5),
    overviewP95Ms: percentile(timings.overview, 0.95),
    listP50Ms: percentile(timings.list, 0.5),
    listP95Ms: percentile(timings.list, 0.95),
    overviewCacheHits: cacheHits
  }
}

const output = {
  generatedAt: new Date().toISOString(),
  machine: { platform: process.platform, release: os.release(), cpu: os.cpus()[0]?.model, memoryGb: Number((os.totalmem() / 1024 ** 3).toFixed(1)) },
  runtime: { node: process.version, iterations },
  dataset: { accidentCount: accidents.length, datasetSignature },
  local: {
    overviewColdMs,
    overviewWarm: { p50Ms: overviewWarm.p50Ms, p95Ms: overviewWarm.p95Ms, maxMs: overviewWarm.maxMs, groups: overviewWarm.result.groups.length },
    listWarm: { p50Ms: listWarm.p50Ms, p95Ms: listWarm.p95Ms, maxMs: listWarm.maxMs, rows: listWarm.result.items.length },
    sqliteCacheRead: { p50Ms: cacheRead.p50Ms, p95Ms: cacheRead.p95Ms, maxMs: cacheRead.maxMs }
  },
  http: await httpBenchmark()
}

console.log(JSON.stringify(output, null, 2))
db.close()
