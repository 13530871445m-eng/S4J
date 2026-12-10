import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { initializeAuthSchema } from '../auth/schema.js'
import { initializeValidationSchema } from '../validation/schema.js'
import { initializeSpecialGasSchema } from '../domains/specialGas/schema.js'
import { createSpecialGasRepository } from '../domains/specialGas/repository.js'

const databases = []
afterEach(() => { for (const db of databases.splice(0)) db.close() })

describe('special gas repository', () => {
  it('stores a new immutable scenario version instead of overwriting JSON', () => {
    const db = new DatabaseSync(':memory:')
    databases.push(db)
    initializeAuthSchema(db)
    initializeValidationSchema(db)
    initializeSpecialGasSchema(db)
    const repository = createSpecialGasRepository(db, { now: () => '2026-07-14T00:00:00.000Z', randomUUID: () => `scenario-${repositoryCounter++}` })
    const first = repository.createScenario({ scenarioKey: 'connection-leak', payload: { diameterM: 0.002 } }, { createdBy: null })
    const second = repository.createScenario({ scenarioKey: 'connection-leak', payload: { diameterM: 0.003 } }, { createdBy: null })
    expect(first.version).toBe(1)
    expect(second.version).toBe(2)
    expect(repository.getScenario(first.id).input.diameterM).toBe(0.002)
    expect(repository.getLatestScenario('connection-leak').input.diameterM).toBe(0.003)
  })
})

let repositoryCounter = 1
