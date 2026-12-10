import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { corsHeaders } from '../httpUtils.js'

describe('cookie-safe HTTP headers', () => {
  it('uses same-origin defaults without a wildcard and permits CSRF/PATCH preflight', () => {
    const headers = corsHeaders()
    expect(headers['Access-Control-Allow-Origin']).toBeUndefined()
    expect(headers['Access-Control-Allow-Credentials']).toBeUndefined()
    expect(headers['Access-Control-Allow-Methods']).toContain('PATCH')
    expect(headers['Access-Control-Allow-Headers']).toContain('X-CSRF-Token')
  })

  it('uses the exact explicitly configured local origin with credentials', () => {
    const moduleUrl = new URL('../httpUtils.js', import.meta.url).href
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { corsHeaders } from ${JSON.stringify(moduleUrl)}
      process.stdout.write(JSON.stringify(corsHeaders()))
    `], {
      encoding: 'utf8',
      env: { ...process.env, S4J_CORS_ORIGIN: 'http://127.0.0.1:5173' }
    })
    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      'Access-Control-Allow-Origin': 'http://127.0.0.1:5173',
      'Access-Control-Allow-Credentials': 'true'
    })
  })

  it('contains no wildcard CORS response in the application HTTP layer', () => {
    const source = readFileSync(fileURLToPath(new URL('../applicationRuntime.js', import.meta.url)), 'utf8')
    expect(source).not.toMatch(/Access-Control-Allow-Origin['"]?\s*:\s*['"]\*['"]/) 
    expect(source).toContain('corsHeaders()')
  })
})
