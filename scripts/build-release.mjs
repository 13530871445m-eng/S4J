import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  copyPath,
  copyTree,
  findDeveloperAbsolutePaths,
  sanitizeRuntimeHostPaths,
  formatReleaseDate,
  projectRoot,
  releaseFileEntries,
  RELEASE_VERSION,
  validateAccidentData,
  writeChecksums
} from './releaseCommon.mjs'

const SOURCE_DIRECTORIES = ['server', 'shared', 'scripts', 'public']
const SOURCE_FILES = [
  '.env.production',
  'index.html',
  'package.json',
  'package-lock.json',
  'pyproject.toml',
  'README.md',
  'Start-S4J-Workspace.bat',
  'Stop-S4J-Workspace.bat'
]

function runFrontendBuild(rootDir) {
  const viteEntry = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js')
  const result = spawnSync(process.execPath, [viteEntry, 'build'], {
    cwd: rootDir,
    env: process.env,
    stdio: 'inherit',
    windowsHide: true
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`Frontend build failed with exit code ${result.status}`)
}

function assertSourceLayout(rootDir) {
  const required = [
    'src/App.vue',
    'src/views/WorkbenchPage.vue',
    'src/features/specialGas',
    'src/stores/workbenchAnalysis.js',
    'server/index.js',
    'server/app/lifecycle.js',
    'server/routes/router.js',
    'server/domains/specialGas',
    'server/workspace/accidents.json',
    'dist/.vite/manifest.json',
    '_runtime/python/python.exe',
    '_runtime/node/node.exe'
  ]
  const missing = required.filter((relativePath) => !existsSync(path.join(rootDir, relativePath)))
  if (missing.length > 0) throw new Error(`Unified source layout incomplete: ${missing.join(', ')}`)
}

function packageReadme() {
  return `# S4J 运行工作台包\n\n版本：${RELEASE_VERSION}\n\n这是由根目录唯一源码自动生成的离线运行快照。\n\n1. 双击\`Start-S4J-Workspace.bat\` 启动工作台。\n2. 浏览器访问 http://127.0.0.1:3030。\n3. 双击\`Stop-S4J-Workspace.bat\` 停止服务。\n\n\`项目文件\`是发布快照，不在包内直接维护。修改请回到根目录，完成测试后重新执行\`npm.cmd run release:build\`。\n\n首次启动会初始化新的 SQLite 并从事故快照种子数据。管理员可在项目文件目录运行\`npm.cmd run auth:create-admin\`。\n`
}

export function buildRelease({ rootDir = projectRoot, releaseDate = process.env.S4J_RELEASE_DATE || formatReleaseDate() } = {}) {
  assertSourceLayout(rootDir)
  const data = validateAccidentData(rootDir)

  const releaseName = `提交包_统一版_${releaseDate}`
  const releaseDir = path.join(rootDir, 'release', releaseName)
  const projectDir = path.join(releaseDir, '01程序', '项目文件')
  rmSync(releaseDir, { recursive: true, force: true })
  mkdirSync(projectDir, { recursive: true })

  for (const directory of SOURCE_DIRECTORIES) {
    copyTree(path.join(rootDir, directory), path.join(projectDir, directory), directory)
  }
  copyTree(path.join(rootDir, 'dist'), path.join(projectDir, 'dist'), 'dist')
  copyTree(path.join(rootDir, '_runtime', 'python'), path.join(projectDir, '_runtime', 'python'), '_runtime/python')
  copyTree(path.join(rootDir, '_runtime', 'node'), path.join(projectDir, '_runtime', 'node'), '_runtime/node')
  sanitizeRuntimeHostPaths(path.join(projectDir, '_runtime'))
  if (existsSync(path.join(rootDir, 'server', 'models'))) {
    copyTree(path.join(rootDir, 'server', 'models'), path.join(projectDir, 'server', 'models'), 'server/models')
  }
  for (const file of SOURCE_FILES) {
    copyPath(path.join(rootDir, file), path.join(projectDir, file), file)
  }
  const npmCli = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const install = spawnSync(npmCli, ['ci', '--omit=dev'], {
    cwd: projectDir,
    env: process.env,
    stdio: 'inherit',
    windowsHide: true,
    shell: process.platform === 'win32'
  })
  if (install.status !== 0) throw new Error(`Release npm ci --omit=dev failed with exit code ${install.status}`)
  copyPath(path.join(rootDir, 'docs', '源码与提交包边界.md'), path.join(projectDir, 'docs', '源码与提交包边界.md'), 'docs/源码与提交包边界.md')
  copyTree(path.join(rootDir, 'docs', 'research'), path.join(projectDir, 'docs', 'research'), 'docs/research')
  const pathMatches = findDeveloperAbsolutePaths(projectDir)
  if (pathMatches.length > 0) {
    throw new Error(`Developer absolute paths found in release source: ${JSON.stringify(pathMatches.slice(0, 5))}`)
  }
  writeFileSync(path.join(releaseDir, '01程序', 'README.md'), packageReadme(), 'utf8')

  const historyDir = path.join(rootDir, '提交包_20260629_最终版')
  const materialDirectories = ['02项目介绍与材料', '03视频与截图', '04数据']
  for (const directory of materialDirectories) {
    const source = path.join(historyDir, directory)
    const target = path.join(releaseDir, directory)
    if (existsSync(source)) copyTree(source, target, directory)
    else mkdirSync(target, { recursive: true })
  }

  const manifest = {
    schemaVersion: 1,
    project: 'S4J',
    version: RELEASE_VERSION,
    generatedAt: new Date().toISOString(),
    releaseName,
    sourceOfTruth: 'workspace-root',
    sourceLayout: {
      frontendEntry: '01程序/项目文件/dist/index.html',
      workbenchEntry: '01程序/项目文件/dist/index.html',
      backendEntry: '01程序/项目文件/server/index.js',
      backendLifecycle: '01程序/项目文件/server/app/lifecycle.js'
    },
    data: {
      accidentCount: data.count,
      accidentIdHash: data.idHash,
      files: data.files
    },
    runtime: {
      node: '01程序/项目文件/_runtime/node/node.exe',
      python: '01程序/项目文件/_runtime/python/python.exe',
      nodeModules: '01程序/项目文件/node_modules',
      checksumScope: 'source, static data, build output, and materials'
    },
    excluded: [
      '.git', '.superpowers', 'archives', 'tmp', 'SQLite/WAL/SHM',
      'logs', 'Python model cache', 'GNN/validation runtime output',
      'developer absolute paths', 'second source snapshot'
    ],
    files: releaseFileEntries(releaseDir)
  }
  writeFileSync(path.join(releaseDir, 'release-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  writeChecksums(releaseDir, manifest.files)

  return { releaseDir, releaseName, manifest }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  runFrontendBuild(projectRoot)
  const result = buildRelease()
  console.log(`Release built: ${path.relative(projectRoot, result.releaseDir)}`)
}
