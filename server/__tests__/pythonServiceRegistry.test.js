import { describe, expect, it, vi } from 'vitest'
import { createPythonServiceRegistry } from '../runtime/pythonServiceRegistry.js'

describe('python service registry', () => {
  it('rejects unknown services and forwards registered requests', async () => {
    const request = vi.fn(async (payload) => ({ status: 'ok', payload }))
    const registry = createPythonServiceRegistry({
      serverDir: 'server',
      poolFactory: () => ({ request, shutdown: vi.fn() })
    })
    registry.register({ id: 'semantic', scriptName: 'similarity_worker.py', requiredModules: [], timeoutMs: 9000, poolSize: 1 })
    await expect(registry.run('missing', {})).rejects.toMatchObject({ code: 'PYTHON_SERVICE_NOT_REGISTERED' })
    await expect(registry.run('semantic', { rowsA: ['a'] })).resolves.toEqual({ status: 'ok', payload: { rowsA: ['a'] } })
    expect(request).toHaveBeenCalledWith({ rowsA: ['a'] }, 9000)
  })
})
