import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildApiRouter } from '../routes/index.js'

const REQUIRED_ROUTES = [
  ['GET', '/api/health'],
  ['GET', '/api/bootstrap'],
  ['POST', '/api/reports/parse'],
  ['GET', '/api/trace/full/1'],
  ['POST', '/api/trace/reverse'],
  ['POST', '/api/predict/forward'],
  ['GET', '/api/workbench/trust'],
  ['GET', '/api/scenario/catalog'],
  ['GET', '/api/validation/projects']
]

function createContext() {
  const noop = () => null
  return new Proxy({
    sendJson: noop,
    sendNoContent: noop,
    sendAttachment: noop,
    readJsonBody: async () => ({}),
    getAllAccidents: () => [],
    getAllRiskPoints: () => [],
    getDatasetSignature: () => 'fixture-signature',
    getCaseLibrarySignature: () => 'fixture-signature',
    getLecConfig: () => ({}),
    getAiConfig: () => ({}),
    summarizeAccimapValidation: () => ({})
  }, {
    get(target, key) { return key in target ? target[key] : noop }
  })
}

describe('single API router parity', () => {
  it('resolves every production API through one router', () => {
    const router = buildApiRouter(createContext())
    for (const [method, pathname] of REQUIRED_ROUTES) {
      expect(router.resolve(method, pathname), `${method} ${pathname}`).not.toBeNull()
    }
  })

  it('does not keep direct pathname dispatch branches in the server entrypoint', () => {
    const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
    expect(source).not.toMatch(/pathname ===|pathname\.startsWith/)
  })
})
