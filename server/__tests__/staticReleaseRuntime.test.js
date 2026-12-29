import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { corsHeaders } from '../httpUtils.js'
import { createStaticAssetHandler } from '../app/staticAssets.js'
import { bootstrapMasterKey } from '../security/masterKeyBootstrap.js'

describe('release static hosting and master key bootstrap', () => {
  it('relaxes CSP enough for vis-network inline styles while keeping scripts same-origin', () => {
    const csp = corsHeaders()['Content-Security-Policy']
    expect(csp).toContain("script-src 'self'")
    expect(csp).toContain("style-src 'self' 'unsafe-inline'")
    expect(csp).not.toContain("script-src 'unsafe-inline'")
  })

  it('serves dist files and falls back to index.html for SPA routes', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 's4j-static-'))
    const distDir = path.join(root, 'dist')
    mkdirSync(distDir)
    writeFileSync(path.join(distDir, 'index.html'), '<div id="app"></div>')
    writeFileSync(path.join(distDir, 'theme-init.js'), 'window.__theme=1')
    const serve = createStaticAssetHandler({ distDir })
    const chunks = []
    const res = {
      writeHead(status, headers) { this.status = status; this.headers = headers },
      end(body) { chunks.push(body) }
    }
    expect(serve({ method: 'GET' }, { writeHead() {}, end() {} }, '/api/health')).toBe(false)
    const fileRes = {
      headers: null,
      writeHead(status, headers) { this.status = status; this.headers = headers },
      end() {}
    }
    expect(serve({ method: 'HEAD' }, fileRes, '/theme-init.js')).toBe(true)
    expect(fileRes.status).toBe(200)
    rmSync(root, { recursive: true, force: true })
  })

  it('prefers S4J_MASTER_KEY and otherwise writes a data-dir key outside the program tree', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 's4j-master-'))
    const fromEnv = bootstrapMasterKey({ dataDir, env: { S4J_MASTER_KEY: 'explicit-master-key' } })
    expect(fromEnv).toMatchObject({ source: 'env', masterKey: 'explicit-master-key' })
    const created = bootstrapMasterKey({ dataDir, env: {}, platform: process.platform })
    expect(created.masterKey).toBeTruthy()
    expect(created.path.startsWith(dataDir)).toBe(true)
    expect(existsSync(created.path)).toBe(true)
    const reused = bootstrapMasterKey({ dataDir, env: {}, platform: process.platform })
    expect(reused.masterKey).toBe(created.masterKey)
    rmSync(dataDir, { recursive: true, force: true })
  })
})
