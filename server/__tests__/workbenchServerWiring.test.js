import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

describe('workbench server dependency wiring', () => {
  it('passes the attachment sender to the unified API router exactly once', () => {
    const source = readFileSync(path.join(process.cwd(), 'server/applicationRuntime.js'), 'utf8')
    const start = source.indexOf('const apiRouter = buildApiRouter({')
    const end = source.indexOf('\n})', start)
    const block = source.slice(start, end)
    expect(block.match(/\bsendAttachment\b/g) || []).toHaveLength(1)
    expect(block).toMatch(/\bdb\b/)
  })
})
