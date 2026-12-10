import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

describe('internal validation CLI', () => {
  it('exposes a stable npm command for the internal validation runner', () => {
    const packageJson = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
    expect(packageJson.scripts['validate:internal']).toBe('node scripts/run-internal-validation.mjs')
  })

  it('returns the validation run exit code and prints the persisted report identifiers', async () => {
    const { runValidationCli } = await import('../../scripts/run-internal-validation.mjs')
    const output = []
    const execute = vi.fn(() => ({
      projectId: 'project-1',
      runId: 'run-1',
      reportId: 'report-1',
      validationStatus: 'research',
      exitCode: 1,
      failures: [{ code: 'FAILED_GATE' }]
    }))

    const exitCode = await runValidationCli([
      '--project-id', 'project-1',
      '--artifacts', 'E:/validation/algorithm-artifacts.json',
      '--bootstrap-iterations', '40'
    ], {
      execute,
      stdout: (text) => output.push(text),
      stderr: (text) => output.push(text)
    })

    expect(exitCode).toBe(1)
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({
      projectId: 'project-1',
      artifactsPath: 'E:/validation/algorithm-artifacts.json',
      bootstrapIterations: 40
    }))
    expect(output.join('')).toContain('report-1')
    expect(output.join('')).toContain('research')
  })

  it('fails before execution when the project id is missing', async () => {
    const { runValidationCli } = await import('../../scripts/run-internal-validation.mjs')
    const errors = []
    const exitCode = await runValidationCli([], {
      execute: vi.fn(),
      stdout: vi.fn(),
      stderr: (text) => errors.push(text)
    })

    expect(exitCode).toBe(1)
    expect(errors.join('')).toContain('--project-id')
  })
})
