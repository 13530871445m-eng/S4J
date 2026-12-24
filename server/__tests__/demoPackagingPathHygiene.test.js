import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const serverEntryPath = path.resolve(process.cwd(), 'server/index.js')
const accidentsPath = path.resolve(process.cwd(), 'server/workspace/accidents.json')
const bundledPythonPath = path.resolve(process.cwd(), '.venv_runtime', 'Scripts', 'python.exe')
const bundledPythonConfigPath = path.resolve(process.cwd(), '.venv_runtime', 'pyvenv.cfg')
const launchScriptPath = path.resolve(process.cwd(), 'scripts/launch-workspace.ps1')
const pythonProjectPath = path.resolve(process.cwd(), 'pyproject.toml')
const pythonLockPath = path.resolve(process.cwd(), 'uv.lock')
const pythonDependencyCheckPath = path.resolve(process.cwd(), 'server/_check_deps.py')
const serverEntrySource = fs.readFileSync(serverEntryPath, 'utf8')
const launchScriptSource = fs.readFileSync(launchScriptPath, 'utf8')
const pythonProjectSource = fs.readFileSync(pythonProjectPath, 'utf8')
const pythonDependencyCheckSource = fs.readFileSync(pythonDependencyCheckPath, 'utf8')
const coreDependenciesMatch = pythonProjectSource.match(/dependencies\s*=\s*\[([\s\S]*?)\]/)
const coreDependenciesBlock = coreDependenciesMatch ? coreDependenciesMatch[1] : ''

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
    if (!fs.existsSync(path.resolve(process.cwd(), '.venv_runtime'))) return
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
    expect(fs.existsSync(pythonLockPath)).toBe(true)
    expect(coreDependenciesBlock).toMatch(/"pypdf\b/)
    expect(coreDependenciesBlock).toMatch(/"pdfplumber\b/)
    expect(coreDependenciesBlock).toMatch(/"pgmpy>=1/)
    expect(coreDependenciesBlock).not.toMatch(/"torch\b/)
    expect(coreDependenciesBlock).not.toMatch(/"dowhy\b/)
    expect(coreDependenciesBlock).not.toMatch(/"pyswarm\b/)
    expect(pythonDependencyCheckSource).toContain("'pypdf'")
    expect(pythonDependencyCheckSource).toContain("'pdfplumber'")
  })
})
