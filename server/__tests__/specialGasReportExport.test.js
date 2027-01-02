import AdmZip from 'adm-zip'
import { describe, expect, it } from 'vitest'
import { createSpecialGasReportDocx } from '../domains/specialGas/reports/reportExport.js'

function reportFixture() {
  return {
    run: { id: 'run-1', status: 'complete', modelVersion: 'special-gas-v1', inputHash: 'input-hash', resultHash: 'result-hash', result: { sourceType: 'simulation', release: {}, concentration: {}, interlock: {}, fmea: {}, hazop: {}, lopa: {}, graph: {}, limitations: ['两区近似'] } },
    scenario: { id: 'scenario-1', input: { telemetry: { sourceType: 'simulation', scenarioId: 'connection-leak', seed: 20260714 } } },
    evidence: [{ sourceRef: 'nist-h2', sourceLocator: 'section 1', text: 'Hydrogen source', validationStatus: 'candidate' }],
    models: [{ id: 'special-gas-release', version: '1.0.0', releaseStatus: 'research' }, { id: 'special-gas-concentration', version: '1.0.0', releaseStatus: 'research' }, { id: 'special-gas-barriers', version: '1.0.0', releaseStatus: 'research' }],
    sources: [{ id: 'nist-h2', title: 'Hydrogen', publisher: 'NIST', version: 'web', verificationStatus: 'candidate' }]
  }
}

describe('special gas report export', () => {
  it('creates a UTF-8 traceable report without local paths or absolute claims', async () => {
    const buffer = await createSpecialGasReportDocx(reportFixture())
    expect(buffer.subarray(0, 2).toString()).toBe('PK')
    const zip = new AdmZip(buffer)
    const text = zip.readAsText('word/document.xml')
    for (const required of ['仿真数据', '输入快照哈希', '模型版本', '适用限制', 'FMEA', 'HAZOP', 'LOPA', '证据来源']) expect(text).toContain(required)
    expect(text).not.toMatch(/[A-Z]:\\|Traceback|必然安全|绝对准确/)
    expect((text.match(/<w:tbl/g) || []).length).toBeGreaterThanOrEqual(6)
    expect(text).not.toMatch(/\{"|\[\{"|\[object Object\]/)
    expect(text).toMatch(/待原件核验|candidate/)
  })

  it('renders persisted tradeoff and uncertainty summaries in reports', async () => {
    const fixture = reportFixture()
    fixture.run.result.tradeoff = {
      recommended: { voting: '2oo3', detectorLocation: 'room', tripTimeSeconds: 1.2, spuriousTripScore: 0.28, pfdScore: 0.28 },
      candidates: [{ voting: '1oo1' }, { voting: '2oo3' }],
      rescanCount: 1
    }
    fixture.run.result.uncertainty = {
      status: 'complete',
      method: 'lhs-sobol',
      iterations: 128,
      p5: 0.01,
      p50: 0.02,
      p95: 0.03,
      sensitivityRanking: [{ parameter: 'diameterM', spearmanRho: 0.91 }],
      limitations: ['研究级不确定性']
    }
    const buffer = await createSpecialGasReportDocx(fixture)
    const text = new AdmZip(buffer).readAsText('word/document.xml')
    expect(text).toContain('权衡建议：2oo3 @ room')
    expect(text).toContain('重扫次数：1')
    expect(text).toContain('lhs-sobol')
    expect(text).toContain('P5/P50/P95')
    expect(text).toContain('diameterM')
    expect(text).toContain('研究级不确定性')
  })

  it('redacts full Windows drive paths without corrupting URLs', async () => {
    const fixture = reportFixture()
    fixture.evidence = [{ sourceRef: 'x', sourceLocator: 'C:\\Users\\demo\\confidential\\report.xlsx', text: 'see https://example.com/a and D:/data/x.json', validationStatus: 'candidate' }]
    const buffer = await createSpecialGasReportDocx(fixture)
    const text = new AdmZip(buffer).readAsText('word/document.xml')
    expect(text).toContain('https://example.com/a')
    expect(text).toContain('[path omitted]')
    expect(text).not.toContain('Users')
    expect(text).not.toContain('confidential')
    expect(text).not.toContain('report.xlsx')
    expect(text).not.toContain('data/x.json')
  })
})

