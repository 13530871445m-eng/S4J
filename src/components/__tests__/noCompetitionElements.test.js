import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function productionFiles(roots) {
  const files = []
  const visit = (path) => {
    if (path.includes('__tests__') || path.includes('data\\python-cache') || path.includes('data/python-cache')) return
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const child = join(path, entry.name)
      if (entry.isDirectory()) visit(child)
      else if (/\.(js|vue)$/.test(entry.name)) files.push(child)
    }
  }
  roots.forEach(visit)
  return files
}

describe('program contains no competition-specific elements', () => {
  it('removes competition components, state and functions from production code', () => {
    const forbidden = [
      ['Competition', 'Demo'].join(''),
      ['competition', 'Demo'].join(''),
      ['build', 'Competition', 'Demo', 'Script'].join(''),
      ['get', 'Competition', 'Demo', 'Summary'].join('')
    ]
    const violations = []
    for (const file of productionFiles(['src', 'server'])) {
      const source = readFileSync(file, 'utf8')
      for (const term of forbidden) {
        if (source.includes(term)) violations.push(`${file}: ${term}`)
      }
    }
    expect(violations).toEqual([])
  })

  it('contains no fixed reference match-rate configuration', () => {
    const files = productionFiles(['src', 'server'])
    expect(files.some((file) => file.endsWith('referenceValidation.js'))).toBe(false)
    const violations = []
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      if (/causeMatchRate\s*:\s*0\.|riskLevelMatchRate\s*:\s*0\./.test(source)) violations.push(file)
    }
    expect(violations).toEqual([])
  })
})
