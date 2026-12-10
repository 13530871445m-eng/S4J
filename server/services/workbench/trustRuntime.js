import { readFileSync } from 'node:fs'
import { createSourceRegistry } from './sourceRegistry.js'
import { createModelRegistry } from './modelRegistry.js'
import { createModelReleaseRegistry } from './modelReleaseRegistry.js'

const sources = JSON.parse(readFileSync(new URL('../../data/workbenchSources.json', import.meta.url), 'utf8'))
const models = JSON.parse(readFileSync(new URL('../../data/workbenchModels.json', import.meta.url), 'utf8'))

const sourceRegistry = createSourceRegistry(sources)
export function getWorkbenchTrustRuntime({ db, datasetSignature } = {}) {
  const effectiveModels = db
    ? createModelReleaseRegistry(db).overlay(models, { datasetSignature })
    : models
  return { sourceRegistry, modelRegistry: createModelRegistry(effectiveModels, sourceRegistry) }
}
