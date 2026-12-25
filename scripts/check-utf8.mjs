import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(fileURLToPath(new URL('../', import.meta.url)))
const excluded = new Set([
  'node_modules',
  'dist',
  '.git',
  '.venv',
  '.venv_runtime',
  '_runtime',
  'tmp',
  'archives',
  'release',
  '.agents',
  '.opencode',
  'docs',
  '.superpowers',
  'python-cache',
  'gnn-runs',
  'gold-case-review',
  'source-backed-review',
  '提交包_20260629',
  '提交包_20260629_最终版'
])
const extensions = new Set(['.js', '.mjs', '.vue', '.css', '.scss', '.sass', '.json', '.md', '.py', '.html'])
const invalid = []
const bom = []
let checked = 0

function visit(directory) {
  for (const name of readdirSync(directory)) {
    if (excluded.has(name)) continue
    const absolutePath = path.join(directory, name)
    const stats = statSync(absolutePath)
    if (stats.isDirectory()) {
      visit(absolutePath)
      continue
    }
    if (!extensions.has(path.extname(name).toLowerCase())) continue
    const buffer = readFileSync(absolutePath)
    checked += 1
    if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) bom.push(path.relative(root, absolutePath))
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(buffer)
    } catch {
      invalid.push(path.relative(root, absolutePath))
    }
  }
}

visit(root)
console.log(JSON.stringify({ checked, invalid, bom, ok: invalid.length === 0 && bom.length === 0 }, null, 2))
if (invalid.length > 0 || bom.length > 0) process.exitCode = 1
