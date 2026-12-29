import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const targetDir = path.join(rootDir, '_runtime', 'python')
const nodeTargetDir = path.join(rootDir, '_runtime', 'node')
const CORE_PACKAGES = [
  'numpy>=1.24,<2.6',
  'pandas>=2.2,!=3.0.4,<3.2',
  'pgmpy>=1.0,<1.2',
  'statsmodels>=0.14,<0.15',
  'networkx>=3,<4',
  'causal-learn>=0.1.3,<0.2',
  'pypdf>=4,<7',
  'pdfplumber>=0.11,<0.12',
  'onnxruntime',
  'tokenizers>=0.21,<1'
]

function candidateHomes() {
  const homes = []
  if (process.env.S4J_PORTABLE_PYTHON_HOME) homes.push(process.env.S4J_PORTABLE_PYTHON_HOME)
  const uvRoot = process.env.UV_PYTHON_INSTALL_DIR || path.join('D:', 'Programs', 'uv', 'python')
  if (existsSync(uvRoot)) {
    const names = readdirSync(uvRoot).filter((name) => /cpython-3\.12/i.test(name))
    names.sort((left, right) => right.localeCompare(left, undefined, { numeric: true }))
    for (const name of names) homes.push(path.join(uvRoot, name))
  }
  return homes.filter((home) => existsSync(path.join(home, 'python.exe')) || existsSync(path.join(home, 'bin', 'python')))
}

function candidateNodeHomes() {
  const homes = []
  if (process.env.S4J_PORTABLE_NODE_HOME) homes.push(process.env.S4J_PORTABLE_NODE_HOME)
  homes.push(path.join('D:', 'CodexSkills', 'tools', 'node-24.19.0'))
  homes.push(path.join('E:', 'node.js'))
  return homes.filter((home) => existsSync(path.join(home, 'node.exe')) || existsSync(path.join(home, 'bin', 'node')))
}

function copyNodeHome(home) {
  rmSync(nodeTargetDir, { recursive: true, force: true })
  mkdirSync(nodeTargetDir, { recursive: true })
  const windows = path.join(home, 'node.exe')
  const posix = path.join(home, 'bin', 'node')
  if (existsSync(windows)) cpSync(windows, path.join(nodeTargetDir, 'node.exe'))
  else cpSync(posix, path.join(nodeTargetDir, 'node'))
}

function copyPythonHome(home) {
  rmSync(targetDir, { recursive: true, force: true })
  mkdirSync(path.dirname(targetDir), { recursive: true })
  cpSync(home, targetDir, {
    recursive: true,
    dereference: true,
    filter(sourcePath) {
      const relative = path.relative(home, sourcePath).replaceAll('\\', '/')
      if (!relative) return true
      const segments = relative.split('/')
      if (segments.includes('__pycache__')) return false
      if (relative.endsWith('pyvenv.cfg')) return false
      if (['include', 'tcl', 'Tools', 'Doc'].includes(segments[0])) return false
      if (segments[0] === 'Lib' && ['test', 'idlelib', 'tkinter', 'turtledemo', 'ensurepip', 'venv'].includes(segments[1])) return false
      if (segments[0] === 'DLLs' && /^(?:tcl|tk|_tkinter)/i.test(segments[1] || '')) return false
      return true
    }
  })
}

function pythonExe() {
  const windows = path.join(targetDir, 'python.exe')
  const posix = path.join(targetDir, 'bin', 'python')
  if (existsSync(windows)) return windows
  if (existsSync(posix)) return posix
  throw new Error('Portable Python executable was not created')
}

export function preparePortableRuntime() {
  const home = candidateHomes()[0]
  if (!home) throw new Error('未找到可复制的 Python 3.12 安装目录。请设置 S4J_PORTABLE_PYTHON_HOME。')
  copyPythonHome(home)
  const exe = pythonExe()
  const pipBase = ['-m', 'pip', 'install', '--disable-pip-version-check', '--break-system-packages']
  const pipUpgrade = spawnSync(exe, [...pipBase, '--upgrade', 'pip'], {
    cwd: rootDir,
    stdio: 'inherit',
    windowsHide: true
  })
  if (pipUpgrade.status !== 0) throw new Error(`Portable Python pip upgrade failed: ${pipUpgrade.status}`)
  const install = spawnSync(exe, [...pipBase, ...CORE_PACKAGES], {
    cwd: rootDir,
    stdio: 'inherit',
    windowsHide: true
  })
  if (install.status !== 0) throw new Error(`Portable Python dependency install failed: ${install.status}`)
  prunePortablePython(targetDir)
  const marker = path.join(targetDir, 'S4J_PORTABLE_RUNTIME.txt')
  writeFileSync(marker, `python=_runtime/python/python.exe\npackages=${CORE_PACKAGES.join(',')}\n`, 'utf8')
  const pyvenv = path.join(targetDir, 'pyvenv.cfg')
  if (existsSync(pyvenv)) rmSync(pyvenv)
  const nodeHome = candidateNodeHomes()[0]
  if (!nodeHome) throw new Error('未找到可复制的 Node 运行时。请设置 S4J_PORTABLE_NODE_HOME。')
  copyNodeHome(nodeHome)
  return {
    home,
    targetDir,
    python: exe,
    nodeHome,
    node: path.join(nodeTargetDir, existsSync(path.join(nodeTargetDir, 'node.exe')) ? 'node.exe' : 'node'),
    bytes: directorySize(targetDir) + directorySize(nodeTargetDir)
  }
}

function prunePortablePython(pythonDir) {
  const sitePackages = path.join(pythonDir, 'Lib', 'site-packages')
  const removePaths = [
    path.join(sitePackages, 'pip'),
    path.join(pythonDir, 'Scripts'),
    path.join(pythonDir, 'include'),
    path.join(pythonDir, 'tcl'),
    path.join(pythonDir, 'Tools'),
    path.join(pythonDir, 'Doc'),
    path.join(pythonDir, 'Lib', 'test'),
    path.join(pythonDir, 'Lib', 'idlelib'),
    path.join(pythonDir, 'Lib', 'tkinter'),
    path.join(pythonDir, 'Lib', 'turtledemo'),
    path.join(pythonDir, 'Lib', 'ensurepip'),
    path.join(pythonDir, 'DLLs', 'tcl86t.dll'),
    path.join(pythonDir, 'DLLs', 'tk86t.dll'),
    path.join(pythonDir, 'DLLs', '_tkinter.pyd')
  ]
  for (const target of removePaths) {
    if (existsSync(target)) rmSync(target, { recursive: true, force: true })
  }
  const visit = (current) => {
    if (!existsSync(current)) return
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === '__pycache__' || entry.name === 'tests' || entry.name === 'test') {
          rmSync(full, { recursive: true, force: true })
          continue
        }
        visit(full)
        continue
      }
      if (/\.(?:pyc|pyo)$/i.test(entry.name)) rmSync(full, { force: true })
    }
  }
  visit(pythonDir)
  if (existsSync(sitePackages)) {
    for (const entry of readdirSync(sitePackages)) {
      if (/^pip-.*\.dist-info$/i.test(entry)) {
        rmSync(path.join(sitePackages, entry), { recursive: true, force: true })
      }
    }
  }
}

function directorySize(dir) {
  if (!existsSync(dir)) return 0
  return readdirSync(dir, { withFileTypes: true }).reduce((sum, entry) => {
    const full = path.join(dir, entry.name)
    return sum + (entry.isDirectory() ? directorySize(full) : statSync(full).size)
  }, 0)
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  if (process.argv.includes('--prune-only')) {
    prunePortablePython(targetDir)
    console.log(JSON.stringify({ pruned: true, bytes: directorySize(targetDir) + directorySize(nodeTargetDir) }, null, 2))
  } else {
    console.log(JSON.stringify(preparePortableRuntime(), null, 2))
  }
}
