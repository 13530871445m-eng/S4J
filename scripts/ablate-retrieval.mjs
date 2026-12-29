import { existsSync, readdirSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const modelDir = process.env.S4J_EMBED_MODEL_DIR || path.join(rootDir, 'server', 'models', 'bge-small-zh-v1.5-onnx')
const format = process.argv.includes('--format') ? process.argv[process.argv.indexOf('--format') + 1] : 'summary'
const python = process.env.S4J_PYTHON_PATH || path.join(rootDir, '.venv_runtime', 'Scripts', 'python.exe')

function dirSize(dir) {
  if (!existsSync(dir)) return 0
  return readdirSync(dir, { withFileTypes: true }).reduce((sum, entry) => {
    const full = path.join(dir, entry.name)
    return sum + (entry.isDirectory() ? dirSize(full) : statSync(full).size)
  }, 0)
}

function fileSize(filePath) {
  return existsSync(filePath) ? statSync(filePath).size : 0
}

const int8Path = path.join(modelDir, 'model_int8.onnx')
const fp32Path = path.join(modelDir, 'model_fp32.onnx')
const fp16Path = path.join(modelDir, 'model_fp16.onnx')
const tokenizerPath = path.join(modelDir, 'tokenizer.json')
const manifestPath = path.join(modelDir, 'model_manifest.json')
const int8BundleBytes = fileSize(int8Path) + fileSize(tokenizerPath) + fileSize(manifestPath)
const summary = {
  modelDir,
  modelDirBytes: dirSize(modelDir),
  int8Present: existsSync(int8Path),
  fp32Present: existsSync(fp32Path),
  fp16Present: existsSync(fp16Path),
  int8Bytes: fileSize(int8Path),
  fp32Bytes: fileSize(fp32Path),
  fp16Bytes: fileSize(fp16Path),
  int8BundleBytes,
  recommendedPrecision: existsSync(int8Path) && int8BundleBytes <= 35 * 1024 * 1024 ? 'int8' : (existsSync(fp16Path) ? 'fp16' : (existsSync(fp32Path) ? 'fp32' : 'unavailable'))
}

if (summary.int8Present && summary.fp32Present && existsSync(path.join(rootDir, 'server', 'workspace', 'accidents.json'))) {
  const ablation = spawnSync(python, ['-B', path.join(rootDir, 'scripts', 'ablate-retrieval.py')], {
    cwd: rootDir,
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, HF_HUB_OFFLINE: '1' }
  })
  if (ablation.status === 0) {
    Object.assign(summary, JSON.parse(ablation.stdout))
  } else {
    summary.ablationError = (ablation.stderr || ablation.stdout || `exit ${ablation.status}`).slice(0, 500)
    summary.recommendedPrecision = existsSync(fp16Path) ? 'fp16' : (existsSync(fp32Path) ? 'fp32' : summary.recommendedPrecision)
  }
}

if (format === 'summary') console.log(JSON.stringify(summary, null, 2))
else console.log(JSON.stringify(summary))
if (!summary.int8Present && !summary.fp32Present) process.exitCode = 0
if (summary.ablationError) process.exitCode = 1
