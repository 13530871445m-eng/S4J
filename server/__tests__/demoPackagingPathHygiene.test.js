import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const serverEntryPath = path.resolve(process.cwd(), 'server/index.js')
const accidentsPath = path.resolve(process.cwd(), 'server/workspace/accidents.json')
const bundledPythonPath = path.resolve(process.cwd(), '.venv_runtime', 'Scripts', 'python.exe')
const bundledPythonConfigPath = path.resolve(process.cwd(), '.venv_runtime', 'pyvenv.cfg')
const launchScriptPath = path.resolve(process.cwd(), 'scripts/launch-workspace.ps1')
const pythonRequirementsPath = path.resolve(process.cwd(), 'server/requirements.txt')
const pythonDependencyCheckPath = path.resolve(process.cwd(), 'server/_check_deps.py')
const serverEntrySource = fs.readFileSync(serverEntryPath, 'utf8')
const launchScriptSource = fs.readFileSync(launchScriptPath, 'utf8')
const pythonRequirementsSource = fs.readFileSync(pythonRequirementsPath, 'utf8')
const pythonDependencyCheckSource = fs.readFileSync(pythonDependencyCheckPath, 'utf8')

describe('workspace package path hygiene', () => {
  it('does not hard-code a developer runtime path in the backend entry', () => {
    expect(serverEntrySource).not.toContain('codex-primary-runtime/dependencies/python/python.exe')
    expect(serverEntrySource).not.toMatch(/[A-Za-z]:[\\/]Users[\\/]/)
    expect(serverEntrySource).not.toMatch(/[A-Za-z]:[\\/]Code[\\/]/)
  })

  it('does not keep developer-local file urls inside bundled accident data', () => {
    if (!fs.existsSync(accidentsPath)) return
    const accidentsSource = fs.readFileSync(accidentsPath, 'utf8')
    expect(accidentsSource).not.toMatch(/file:\/\/\/+[A-Za-z]:\/Users\//)
  })

  it('ships a bundled Python runtime for the workspace package', () => {
    expect(fs.existsSync(bundledPythonPath)).toBe(true)
    expect(fs.existsSync(bundledPythonConfigPath)).toBe(true)
  })

  it('checks the bundled Python runtime before starting the workspace and keeps fallback visible', () => {
    expect(launchScriptSource).toContain('.venv_runtime')
    expect(launchScriptSource).toContain('_check_deps.py')
    expect(launchScriptSource).toContain('fallback')
    expect(launchScriptSource).not.toContain('the workspace launch has been stopped')
  })

  it('ships PDF report parsing dependencies in the packaged Python runtime contract', () => {
    expect(pythonRequirementsSource).toMatch(/^pypdf\b/m)
    expect(pythonRequirementsSource).toMatch(/^pdfplumber\b/m)
    expect(pythonRequirementsSource).toMatch(/^pgmpy>=1/m)
    expect(pythonRequirementsSource).not.toMatch(/^torch\b/m)
    expect(pythonRequirementsSource).not.toMatch(/^dowhy\b/m)
    expect(pythonRequirementsSource).not.toMatch(/^pyswarm\b/m)
    expect(pythonDependencyCheckSource).toContain("'pypdf'")
    expect(pythonDependencyCheckSource).toContain("'pdfplumber'")
  })
})
