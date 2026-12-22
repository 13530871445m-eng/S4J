// FILE: scripts/clean-ports.js
import { execSync } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const isWindows = process.platform === 'win32'

function parsePorts(argv = process.argv.slice(2)) {
  const argPorts = argv
    .flatMap((s) => String(s).split(','))
    .map((s) => Number(s.trim()))
    .filter(Number.isFinite)

  const envPorts = (process.env.S4J_CLEAN_PORTS || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter(Number.isFinite)

  return argPorts.length ? argPorts : (envPorts.length ? envPorts : [3030, 5173])
}

function canBindPort(port, host) {
  return new Promise((resolve) => {
    const tester = net.createServer()
    tester.unref()
    tester.once('error', (error) => {
      if (error?.code === 'EADDRNOTAVAIL' || error?.code === 'EAFNOSUPPORT') {
        resolve(true)
        return
      }
      resolve(false)
    })
    tester.once('listening', () => tester.close(() => resolve(true)))
    tester.listen(port, host)
  })
}

async function isPortFree(port) {
  const [v4Any, v4Loopback] = await Promise.all([
    canBindPort(port, '0.0.0.0'),
    canBindPort(port, '127.0.0.1')
  ])
  if (!v4Any || !v4Loopback) return false
  return canBindPort(port, '::1')
}

function findListeningPidsForPorts(ports) {
  const pidMap = new Map(ports.map((port) => [port, new Set()]))
  if (!ports.length) return pidMap

  try {
    if (isWindows) {
      const out = execSync('netstat -ano -p TCP', { encoding: 'utf8', windowsHide: true })
      const portSet = new Set(ports)
      for (const line of out.split(/\r?\n/)) {
        if (!/\bLISTENING\b/i.test(line)) continue
        const parts = line.trim().split(/\s+/)
        if (parts.length < 5) continue
        const localAddr = parts[1]
        const pid = Number(parts[parts.length - 1])
        const portMatch = localAddr.match(/:(\d+)$/)
        if (!portMatch || !Number.isFinite(pid) || pid <= 0 || pid === process.pid) continue
        const port = Number(portMatch[1])
        if (portSet.has(port)) pidMap.get(port).add(pid)
      }
      return pidMap
    }

    for (const port of ports) {
      try {
        const out = execSync(`lsof -ti :${port} -sTCP:LISTEN`, { encoding: 'utf8' })
        for (const raw of out.split(/\r?\n/)) {
          const pid = Number(raw.trim())
          if (pid > 0 && pid !== process.pid) pidMap.get(port).add(pid)
        }
      } catch {
        // port not occupied
      }
    }
    return pidMap
  } catch {
    return pidMap
  }
}

function killPid(pid) {
  try {
    if (isWindows) execSync(`taskkill /F /PID ${pid}`, { stdio: 'ignore', windowsHide: true })
    else process.kill(pid, 'SIGTERM')
    return true
  } catch {
    return false
  }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)) }

export async function cleanPorts(ports = [3030, 5173]) {
  const uniquePorts = [...new Set(ports.map(Number).filter(Number.isFinite))]
  if (!uniquePorts.length) return

  // 快速路径：直接检测端口绑定状态（~3ms），空闲时跳过耗时的 netstat/lsof 子进程。
  const freeFlags = await Promise.all(uniquePorts.map((port) => isPortFree(port)))
  const busyPorts = uniquePorts.filter((_, idx) => !freeFlags[idx])
  if (!busyPorts.length) return

  const pidMap = findListeningPidsForPorts(busyPorts)
  const killedPids = new Set()
  for (const port of busyPorts) {
    const pids = [...(pidMap.get(port) || [])]
    if (!pids.length) continue
    console.log(`[clean-ports] port ${port} occupied by pid ${pids.join(', ')}, killing...`)
    for (const pid of pids) {
      if (!killedPids.has(pid)) {
        killPid(pid)
        killedPids.add(pid)
      }
    }
  }

  for (let i = 0; i < 12; i++) {
    const checks = await Promise.all(busyPorts.map((port) => isPortFree(port)))
    if (checks.every(Boolean)) return
    await sleep(120)
  }

  for (const port of busyPorts) {
    if (!(await isPortFree(port))) {
      console.warn(`[clean-ports] port ${port} still busy after 1.5s, continuing anyway`)
    }
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  cleanPorts(parsePorts()).catch((e) => {
    console.error('[clean-ports] error:', e.message)
    process.exit(1)
  })
}
