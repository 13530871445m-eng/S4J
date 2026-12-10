import { mkdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

import { initializeAuthSchema } from '../server/auth/schema.js'
import { createUserRepository } from '../server/auth/userRepository.js'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const defaultDatabasePath = path.join(scriptDirectory, '..', 'server', 'data', 's4j.sqlite')

function parseArguments(argv) {
  const result = { username: '', displayName: '', passwordStdin: false }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--username') result.username = String(argv[++index] || '')
    else if (argument === '--display-name') result.displayName = String(argv[++index] || '')
    else if (argument === '--password-stdin') result.passwordStdin = true
    else throw new Error(`未知参数：${argument}`)
  }
  if (!result.username.trim()) throw new Error('必须提供 --username。')
  return result
}

async function readStdinLine() {
  let input = ''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) input += chunk
  return input.split(/\r?\n/, 1)[0]
}

function readMaskedPassword(prompt = '请输入管理员密码：') {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') return readStdinLine()
  process.stdout.write(prompt)
  return new Promise((resolve, reject) => {
    let value = ''
    const stdin = process.stdin
    const cleanup = () => {
      stdin.off('data', onData)
      stdin.setRawMode(false)
      stdin.pause()
      process.stdout.write('\n')
    }
    const onData = (chunk) => {
      for (const character of String(chunk)) {
        if (character === '\u0003') {
          cleanup()
          reject(new Error('操作已取消。'))
          return
        }
        if (character === '\r' || character === '\n') {
          cleanup()
          resolve(value)
          return
        }
        if (character === '\u0008' || character === '\u007f') {
          value = value.slice(0, -1)
          continue
        }
        if (character >= ' ') value += character
      }
    }
    stdin.setEncoding('utf8')
    stdin.setRawMode(true)
    stdin.resume()
    stdin.on('data', onData)
  })
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  const password = options.passwordStdin ? await readStdinLine() : await readMaskedPassword()
  const databasePath = path.resolve(process.env.S4J_AUTH_DB_PATH || defaultDatabasePath)
  mkdirSync(path.dirname(databasePath), { recursive: true })
  const db = new DatabaseSync(databasePath)
  try {
    initializeAuthSchema(db)
    const users = createUserRepository(db)
    const user = await users.createUser({
      username: options.username,
      displayName: options.displayName || options.username,
      password,
      roleId: 'admin',
      mustChangePassword: true
    })
    process.stdout.write(`已创建本机管理员：${user.username}\n`)
  } finally {
    db.close()
  }
}

main().catch((error) => {
  process.stderr.write(`创建管理员失败：${error.message}\n`)
  process.exitCode = 1
})
