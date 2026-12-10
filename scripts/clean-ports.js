// FILE: scripts/clean-ports.js
import { execSync } from 'node:child_process'
import process from 'node:process'
import net from 'node:net'

const isWindows = process.platform === 'win32'

const argPorts = process.argv.slice(2)
  .flatMap(s => s.split(','))
  .map(s => Number(s.trim()))
  .filter(Number.isFinite)

const envPorts = (process.env.S4J_CLEAN_PORTS || '')
  .split(',')
  .map(s => Number(s.trim()))
  .filter(Number.isFinite)

const ports = argPorts.length ? argPorts : (envPorts.length ? envPorts : [3030, 5173])

function findPids(port) {
  try {
    if (isWindows) {
      const out = execSync(`netstat -ano | findstr :${port}`, { encoding: 'utf8' })
      const pids = new Set()
      for (const line of out.split(/\r?\n/)) {
        const m = line.match(/\s(\d+)\s*$/)
        if (m) {
          const pid = Number(m[1])
          if (pid > 0) pids.add(pid)
        }
      }
      return [...pids]
    }
    const out = execSync(`lsof -ti :${port} -sTCP:LISTEN`, { encoding: 'utf8' })
    return out.split(/\r?\n/).map(s => Number(s.trim())).filter(n => n > 0)
  } catch {
    return []
  }
}

function killPid(pid) {
  try {
    if (isWindows) execSync(`taskkill /F /PID ${pid}`, { stdio: 'ignore' })
    else process.kill(pid, 'SIGTERM')
    return true
  } catch {
    return false
  }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }

function isPortFree(port) {
  return new Promise(resolve => {
    const tester = net.createServer()
    tester.once('error', () => resolve(false))
    tester.once('listening', () => tester.close(() => resolve(true)))
    tester.listen(port, '0.0.0.0')
  })
}

async function cleanPort(port) {
  const pids = findPids(port)
  if (pids.length === 0) return
  console.log(`[clean-ports] port ${port} occupied by pid ${pids.join(', ')}, killing...`)
  for (const pid of pids) killPid(pid)
  for (let i = 0; i < 5; i++) {
    if (await isPortFree(port)) return
    await sleep(300)
  }
  console.warn(`[clean-ports] port ${port} still busy after 1.5s, continuing anyway`)
}

async function main() {
  for (const port of ports) await cleanPort(port)
}

main().catch(e => {
  console.error('[clean-ports] error:', e.message)
  process.exit(1)
})
