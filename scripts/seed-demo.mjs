import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  clearDemoDatabase,
  seedDemoDatabase
} from './demo/seedDemoDatabase.mjs'

function parseArgs(argv) {
  const args = {
    db: '',
    clear: false,
    help: false
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--help' || token === '-h') {
      args.help = true
      continue
    }
    if (token === '--clear') {
      args.clear = true
      continue
    }
    if (token === '--db') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) {
        throw new Error('--db 需要提供数据库文件路径。')
      }
      args.db = value
      index += 1
      continue
    }
    throw new Error(`未知参数：${token}`)
  }
  return args
}

function printHelp() {
  console.log(`用法：
  npm run demo:seed                向独立演示库 server/data/demo.sqlite 写入合成演示数据
  npm run demo:seed -- --db <路径>  写入指定的空演示库（不会覆盖已有数据）
  npm run demo:clear               清除默认合成演示库与演示快照目录
  npm run demo:seed -- --help      显示本帮助

说明：
  - 演示数据全部为虚构的合成数据，带「合成演示」标记，独立于正式运行库和正式事故快照。
  - 目标库已有非合成数据时拒绝执行并报错；重复执行同一演示库不会覆盖或产生变化。`)
}

function printSummary(result, { cleared } = {}) {
  if (cleared) {
    if (!result.cleared) {
      console.log(`[demo:clear] 未发现需要清除的合成演示库：${result.dbPath}`)
      return
    }
    console.log(`[demo:clear] 已清除合成演示库：${result.dbPath}`)
    for (const removed of result.removed) {
      console.log(`  - ${removed}`)
    }
    return
  }
  const stateLabel = result.alreadySeeded ? '已存在且内容一致（未修改）' : '写入完成'
  console.log(`[demo:seed] ${stateLabel}`)
  console.log(`  演示库：${result.dbPath}`)
  console.log(`  数据来源标记：${result.sourceName}`)
  console.log(`  合成说明：${result.notice}`)
  console.log(`  写入/现有数量：事故 ${result.counts.accidents} 条，整改措施 ${result.counts.measures} 条，分析会话 ${result.counts.sessions} 条，5-Why ${result.counts.fiveWhy} 条`)
  console.log(`  措施状态分布：${Object.entries(result.distinctMeasuresByStatus).map(([status, count]) => `${status} ${count}`).join('，')}`)
  console.log('下一步：运行 npm run demo:start 启动隔离演示工作台（默认 http://127.0.0.1:5173）。')
}

function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`[demo:seed] ${error.message}`)
    process.exitCode = 1
    return
  }
  if (args.help) {
    printHelp()
    return
  }
  try {
    if (args.clear) {
      const result = clearDemoDatabase({ dbPath: args.db || undefined })
      printSummary(result, { cleared: true })
      return
    }
    const result = seedDemoDatabase({ dbPath: args.db || undefined })
    printSummary(result)
  } catch (error) {
    console.error(`[demo:seed] ${error.code ? `${error.code}: ` : ''}${error.message}`)
    process.exitCode = 1
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main()
}
