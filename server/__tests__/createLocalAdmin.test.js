import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const projectRoot = fileURLToPath(new URL('../..', import.meta.url))
const scriptPath = path.join(projectRoot, 'scripts', 'create-local-admin.mjs')
const temporaryDirectories = []

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

function createDatabasePath() {
  const directory = mkdtempSync(path.join(tmpdir(), 's4j-auth-cli-'))
  temporaryDirectories.push(directory)
  return path.join(directory, 'auth.sqlite')
}

function runCli(databasePath, { password = 'Secure-Root-2026!', username = 'rootadmin' } = {}) {
  return spawnSync(process.execPath, [
    scriptPath,
    '--username', username,
    '--display-name', '本机管理员',
    '--password-stdin'
  ], {
    cwd: projectRoot,
    encoding: 'utf8',
    input: `${password}\n`,
    env: { ...process.env, S4J_AUTH_DB_PATH: databasePath }
  })
}

describe('local administrator bootstrap command', () => {
  it('is exposed as auth:create-admin and stores only a forced-change password hash', () => {
    const databasePath = createDatabasePath()
    const result = runCli(databasePath)

    expect(result.status).toBe(0)
    expect(`${result.stdout}${result.stderr}`).not.toContain('Secure-Root-2026!')
    const db = new DatabaseSync(databasePath)
    const row = db.prepare('SELECT * FROM users WHERE username = ?').get('rootadmin')
    expect(row).toMatchObject({ display_name: '本机管理员', role_id: 'admin', must_change_password: 1 })
    expect(row.password_hash).not.toBe('Secure-Root-2026!')
    expect(row.password_salt).not.toContain('Secure-Root-2026!')
    db.close()

    const packageJson = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8'))
    expect(packageJson.scripts['auth:create-admin']).toBe('node scripts/create-local-admin.mjs')
  })

  it('rejects a duplicate administrator without changing the existing row', () => {
    const databasePath = createDatabasePath()
    expect(runCli(databasePath).status).toBe(0)
    const duplicate = runCli(databasePath, { password: 'Different-Root-2026!' })

    expect(duplicate.status).not.toBe(0)
    const db = new DatabaseSync(databasePath)
    expect(db.prepare('SELECT COUNT(*) count FROM users').get().count).toBe(1)
    db.close()
  })

  it('rejects weak passwords with a nonzero exit code', () => {
    const databasePath = createDatabasePath()
    const result = runCli(databasePath, { password: '1234567890' })

    expect(result.status).not.toBe(0)
    expect(`${result.stdout}${result.stderr}`).not.toContain('1234567890')
  })
})
