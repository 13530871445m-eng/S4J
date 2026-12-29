import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(fileURLToPath(new URL('../src/features/specialGas', import.meta.url)))
function files(dir) { return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? files(path.join(dir, entry.name)) : [path.join(dir, entry.name)]) }

export function auditSpecialGasUi() {
  const inputLabelViolations = []
  const readabilityViolations = []
  for (const file of files(root).filter((file) => file.endsWith('.vue'))) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(/<input\b[^>]*\bid="([^"]+)"/g)) {
      const escaped = match[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      if (!new RegExp(`<label[^>]+for="${escaped}"`).test(source)) inputLabelViolations.push(path.relative(root, file).replaceAll('\\', '/') + `:${match[1]}`)
    }
    if (source.includes('<input') && !source.includes('font-size: 16px')) readabilityViolations.push(path.relative(root, file).replaceAll('\\', '/') + ':input-font-size')
    if (/min-width\s*:\s*(?:1[3-9]\d{2}|[2-9]\d{3,})px/.test(source)) readabilityViolations.push(path.relative(root, file).replaceAll('\\', '/') + ':fixed-width')
  }
  return { ok: inputLabelViolations.length === 0 && readabilityViolations.length === 0, inputLabelViolations, readabilityViolations, viewportWidths: [1280, 1440] }
}

function run() { const result = auditSpecialGasUi(); console.log(JSON.stringify(result, null, 2)); if (!result.ok) process.exitCode = 1 }
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run()

