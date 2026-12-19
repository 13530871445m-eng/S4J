import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { assertSafeDatabasePath, sanitizeRecordId } from '../security/dataPaths.js'

describe('local data path safety', () => {
  it('accepts an isolated sqlite path and rejects accident snapshots', () => {
    const isolated = path.join(process.cwd(), 'tmp', 'isolated-test.sqlite')
    expect(assertSafeDatabasePath(isolated)).toBe(path.resolve(isolated))
    expect(() => assertSafeDatabasePath(path.join(process.cwd(), 'server', 'workspace', 'accidents.json'))).toThrow(/事故快照|受保护/)
    expect(() => assertSafeDatabasePath(path.join(process.cwd(), 'public', 'data', 'accidents.json'))).toThrow(/事故快照|受保护|公开数据/)
  })

  it('rejects record ids that contain path segments', () => {
    expect(sanitizeRecordId('28')).toBe('28')
    expect(sanitizeRecordId('R-1')).toBe('R-1')
    expect(sanitizeRecordId('../accidents.json')).toBeNull()
    expect(sanitizeRecordId('a/b')).toBeNull()
  })
})
