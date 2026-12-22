import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanPorts } from './clean-ports.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const rootDir = path.resolve(__dirname, '..')
const backendWatchEntry = path.join(rootDir, 'scripts', 'dev-backend-watch.mjs')
const viteEntry = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js')
const children = []
let shuttingDown = false

if (!String(process.env.S4J_LOCAL_MODE || '').trim()) {
  process.env.S4J_LOCAL_MODE = 'true'
}

async function cleanDemoPorts() {
  if (process.env.S4J_SKIP_CLEAN_PORTS === '1') {
    return
  }

  try {
    await cleanPorts([3030, 5173])
  } catch (error) {
    console.warn(`[dev] port cleanup did not finish cleanly (${error?.message || error}), continuing startup...`)
  }
}

function startProcess(name, scriptPath, extraArgs, color) {
  const child = spawn(process.execPath, [scriptPath, ...extraArgs], {
    stdio: ['inherit', 'pipe', 'pipe'],
    shell: false,
    cwd: rootDir,
    env: process.env,
    windowsHide: false
  })

  const prefix = `\x1b[${color}m[${name}]\x1b[0m`
  const writeOutput = (stream, chunk) => {
    const text = chunk.toString()
    const lines = text.split(/\r?\n/)
    const trailingNewline = /\r?\n$/.test(text)
    const completeLines = trailingNewline ? lines.slice(0, -1) : lines

    completeLines.forEach((line) => {
      if (line.length > 0) {
        stream.write(`${prefix} ${line}\n`)
      }
    })

    const remainder = trailingNewline ? '' : lines[lines.length - 1]
    if (remainder) {
      stream.write(`${prefix} ${remainder}\n`)
    }
  }

  child.stdout.on('data', (chunk) => writeOutput(process.stdout, chunk))
  child.stderr.on('data', (chunk) => writeOutput(process.stderr, chunk))
  child.on('exit', (code, signal) => {
    if (shuttingDown) {
      return
    }

    const detail = signal ? `signal ${signal}` : `code ${code ?? 0}`
    console.log(`${prefix} exited with ${detail}`)
    shutdown(code ?? 0)
  })
  child.on('error', (error) => {
    console.error(`${prefix} failed to start: ${error.message}`)
    shutdown(1)
  })

  children.push(child)
}

function shutdown(exitCode = 0) {
  if (shuttingDown) {
    return
  }
  shuttingDown = true

  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM')
    }
  }

  setTimeout(() => process.exit(exitCode), 200)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

await cleanDemoPorts()
const localMode = String(process.env.S4J_LOCAL_MODE || '').trim().toLowerCase() === 'true'
startProcess('backend', backendWatchEntry, [], '36')
startProcess('frontend', viteEntry, localMode ? ['--host', '127.0.0.1'] : [], '35')
