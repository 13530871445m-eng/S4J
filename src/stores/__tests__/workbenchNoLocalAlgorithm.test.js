import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const projectRoot = process.cwd()
const storeFiles = [
  'src/stores/workbenchOverview.js',
  'src/stores/workbenchAnalysis.js'
]

const forbiddenImports = [
  'xlsx',
  'causalMetrics',
  'standardRiskMatrix',
  'bm25Similarity',
  'kNNInference',
  'accimapCascade',
  'algorithmRuntime'
]

describe('workbench stores stay on the server-result boundary', () => {
  it.each(storeFiles)('%s exists and does not import formal local algorithms', (relativePath) => {
    const absolutePath = path.join(projectRoot, relativePath)
    expect(existsSync(absolutePath)).toBe(true)
    if (!existsSync(absolutePath)) return

    const source = readFileSync(absolutePath, 'utf8')
    for (const forbidden of forbiddenImports) {
      expect(source).not.toContain(forbidden)
    }
  })
})
