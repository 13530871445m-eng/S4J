import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('authentication server wiring', () => {
  it('initializes the authentication schema before creating API routers', () => {
    const source = readFileSync(new URL('../applicationRuntime.js', import.meta.url), 'utf8')
    const initialization = source.indexOf('initializeAuthSchema(db)')
    const routerCreation = source.indexOf('const apiRouter = buildApiRouter')

    expect(source).toContain("from './auth/schema.js'")
    expect(source).toContain('buildApiRouter')
    expect(initialization).toBeGreaterThan(-1)
    expect(routerCreation).toBeGreaterThan(initialization)
  })
})
