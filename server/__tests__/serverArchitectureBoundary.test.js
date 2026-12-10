import { describe, expect, it } from 'vitest'
import { auditArchitecture } from '../../scripts/audit-architecture-boundaries.mjs'

describe('server architecture boundaries', () => {
  it('enforces the post-refactor boundaries', () => {
    const result = auditArchitecture()
    expect(result.serverIndexLines).toBeLessThanOrEqual(200)
    expect(result.directRouteBranches).toBe(0)
    expect(result.forbiddenDependencies).toEqual([])
    expect(result.activeLegacyFiles).toEqual([])
    expect(result.entryViolations).toEqual([])
  })
})
