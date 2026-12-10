import { afterEach, describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { createApplication } from '../app/lifecycle.js'

const openDatabases = []

function createMemoryDatabase() {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys=ON')
  openDatabases.push(db)
  return db
}

afterEach(() => {
  while (openDatabases.length > 0) openDatabases.pop().close()
})

describe('server application factory', () => {
  it('creates an application without listening and initializes schemas in order', () => {
    const events = []
    const app = createApplication({
      db: createMemoryDatabase(),
      hooks: {
        onAuthSchema: () => events.push('auth'),
        onValidationSchema: () => events.push('validation')
      }
    })
    expect(events).toEqual(['auth', 'validation'])
    expect(app.server.listening).toBe(false)
    expect(typeof app.close).toBe('function')
  })
})
