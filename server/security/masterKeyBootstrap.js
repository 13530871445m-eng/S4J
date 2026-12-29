import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

function encodeKey(buffer) {
  return Buffer.from(buffer).toString('base64')
}

function decodeKey(text) {
  return Buffer.from(String(text || '').trim(), 'base64')
}

function runDpapi(script, inputBase64) {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    input: inputBase64,
    timeout: 15000
  })
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || 'DPAPI 调用失败')
  }
  return String(result.stdout || '').trim()
}

function protectWindows(rawKey) {
  const script = `
    Add-Type -AssemblyName System.Security
    $raw = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())
    $protected = [Security.Cryptography.ProtectedData]::Protect($raw, $null, 'CurrentUser')
    [Convert]::ToBase64String($protected)
  `
  return runDpapi(script, encodeKey(rawKey))
}

function unprotectWindows(protectedBase64) {
  const script = `
    Add-Type -AssemblyName System.Security
    $protected = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())
    $raw = [Security.Cryptography.ProtectedData]::Unprotect($protected, $null, 'CurrentUser')
    [Convert]::ToBase64String($raw)
  `
  return decodeKey(runDpapi(script, String(protectedBase64 || '').trim()))
}

export function bootstrapMasterKey({ dataDir, env = process.env, platform = process.platform } = {}) {
  if (!dataDir) throw new TypeError('dataDir is required')
  const explicit = String(env?.S4J_MASTER_KEY || '').trim()
  if (explicit) return { source: 'env', masterKey: explicit, path: null }

  const securityDir = path.join(dataDir, 'security')
  mkdirSync(securityDir, { recursive: true })

  if (platform === 'win32') {
    const dpapiPath = path.join(securityDir, 'master.key.dpapi')
    if (existsSync(dpapiPath)) {
      const masterKey = encodeKey(unprotectWindows(readFileSync(dpapiPath, 'utf8')))
      return { source: 'dpapi', masterKey, path: dpapiPath }
    }
    const raw = randomBytes(32)
    writeFileSync(dpapiPath, protectWindows(raw), { encoding: 'utf8' })
    return { source: 'dpapi-created', masterKey: encodeKey(raw), path: dpapiPath }
  }

  const filePath = path.join(securityDir, 'master.key')
  if (existsSync(filePath)) {
    return { source: 'file', masterKey: readFileSync(filePath, 'utf8').trim(), path: filePath }
  }
  const masterKey = encodeKey(randomBytes(32))
  writeFileSync(filePath, masterKey, { encoding: 'utf8', mode: 0o600 })
  try { chmodSync(filePath, 0o600) } catch { /* Windows-like filesystems may ignore mode */ }
  return { source: 'file-created', masterKey, path: filePath }
}
