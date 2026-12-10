/**
 * 后端文件监听自动重启（零依赖）。
 * 仅监听 server/ 与 shared/ 下的源码文件变更，显式忽略 server/data（sqlite 会持续写入，
 * 若被监听会导致重启死循环）、node_modules、测试目录与非源码文件。
 *
 * 用法：node scripts/dev-backend-watch.mjs
 * dev-all.js 以此脚本替代直接 `node server/index.js` 启动后端，实现改代码自动重启。
 */
import { spawn } from 'node:child_process'
import { watch } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const backendEntry = path.join(root, 'server', 'index.js')
const watchedDirs = [path.join(root, 'server'), path.join(root, 'shared')]

// 忽略：依赖、运行数据(sqlite 持续写入会触发重启循环)、日志、测试
const IGNORE = [
  /node_modules/,
  /server[\\/]data/,
  /\.sqlite(\.wal|\.shm)?$/,
  /\.log$/i,
  /[\\/]__tests__[\\/]/,
  /[\\/]\.workbuddy[\\/]/
]
const SRC_RE = /\.(js|mjs|cjs|json)$/i

let child = null
let restarting = false
let debounce = null

function start() {
  console.log('[watch] starting backend...')
  child = spawn(process.execPath, [backendEntry], {
    cwd: root,
    stdio: ['inherit', 'pipe', 'pipe'],
    env: process.env,
    windowsHide: false
  })
  child.stdout.on('data', (d) => process.stdout.write(`[backend] ${d}`))
  child.stderr.on('data', (d) => process.stderr.write(`[backend] ${d}`))
  child.on('exit', (code, sig) => {
    if (restarting) return
    console.log(`[watch] backend exited (${sig ?? code ?? 0})`)
    process.exit(code ?? 0)
  })
}

function restart() {
  if (restarting) return
  restarting = true
  console.log('[watch] 源码变更，重启后端…')
  if (child) child.kill('SIGTERM')
  setTimeout(() => {
    restarting = false
    start()
  }, 300)
}

for (const dir of watchedDirs) {
  try {
    watch(dir, { recursive: true }, (event, filename) => {
      if (!filename) return
      const full = path.join(dir, filename)
      if (IGNORE.some((re) => re.test(full))) return
      if (!SRC_RE.test(full)) return
      clearTimeout(debounce)
      debounce = setTimeout(restart, 150)
    })
    console.log(`[watch] monitoring ${path.relative(root, dir)}/`)
  } catch (err) {
    console.warn(`[watch] 无法监听 ${dir}: ${err.message}`)
  }
}

start()

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (child) child.kill('SIGTERM')
    process.exit(0)
  })
}
