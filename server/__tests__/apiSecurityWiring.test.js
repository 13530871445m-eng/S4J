import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('global request security wiring', () => {
  it('guards the single API router through one session policy', () => {
    const source = readFileSync(new URL('../applicationRuntime.js', import.meta.url), 'utf8')
    const guard = source.indexOf('await requestSecurity.guard(req, res, pathname)')
    const apiRouter = source.indexOf('apiRouter.resolve(req.method, pathname)')

    expect(source).toContain("from './middleware/requestSecurity.js'")
    expect(source).toContain('buildApiRouter')
    expect(guard).toBeGreaterThan(-1)
    expect(apiRouter).toBeGreaterThan(guard)
    expect(source).not.toMatch(/pathname ===|pathname\.startsWith/)
  })

  it('removes the optional API-key bypass and per-route legacy write guards', () => {
    const accidents = readFileSync(new URL('../routes/accidents.js', import.meta.url), 'utf8')
    const riskPoints = readFileSync(new URL('../routes/riskPoints.js', import.meta.url), 'utf8')

    expect(existsSync(new URL('../middleware/auth.js', import.meta.url))).toBe(false)
    expect(accidents).not.toContain('requireAuth')
    expect(riskPoints).not.toContain('requireAuth')
  })
})
