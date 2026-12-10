import AdmZip from 'adm-zip'
import { describe, expect, it } from 'vitest'

import { buildScenarioRouter } from '../routes/index.js'
import { ScenarioInputError } from '../services/scenarioAnalysis/evidence.js'
import { createScenarioReportDocx, validateScenarioReportModel } from '../services/scenarioAnalysis/reportExport.js'

const reportModel = {
  generatedAt: '2026-07-11T08:00:00.000Z',
  trace: {
    normalizedInput: { observedAccidentTypes: ['爆炸'], answers: [{ questionId: 'q|工艺设备|反应釜', answer: 'yes' }] },
    question: { text: '是否涉及反应釜？' },
    candidateChains: [{
      rank: 1,
      confidence: 0.86,
      layers: [{
        levelLabel: '设备与工艺',
        nodes: [{ label: '反应釜超压', confidence: 0.9, evidenceKind: 'case_supported', caseIds: ['CASE-001'] }]
      }]
    }],
    meta: { observedAccidentTypes: ['爆炸'] }
  },
  barrier: {
    healthScore: 78,
    confidence: 0.8,
    coverage: 0.72,
    weakBarriers: [{ name: '联锁保护' }],
    protectionGaps: ['泄压能力不足']
  }
}

function createDependencies(overrides = {}) {
  return {
    getAllAccidents: () => [],
    getCaseLibrarySignature: () => 'test-library',
    sendJson: (res, statusCode, body) => {
      res.statusCode = statusCode
      res.body = body
    },
    readJsonBody: async (req) => req.payload,
    sendAttachment: (res, filename, buffer) => {
      res.filename = filename
      res.buffer = buffer
      res.contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      res.contentDisposition = `attachment; filename=\"safety-scenario-analysis-report.docx\"; filename*=UTF-8''${encodeURIComponent(filename)}`
    },
    createReportDocx: createScenarioReportDocx,
    ...overrides
  }
}

async function request(router, pathname, payload) {
  const match = router.resolve('POST', pathname)
  expect(match).not.toBeNull()
  const res = { statusCode: null, body: null, buffer: null }
  await match.handler({ payload }, res, new URL(`http://localhost${pathname}`), match.params)
  return res
}

describe('scenario DOCX report export', () => {
  it('rejects an empty report model with the scenario input error code', () => {
    expect(() => validateScenarioReportModel({})).toThrow(new ScenarioInputError('invalid_report_model'))
  })

  it('creates a valid DOCX containing required headings and Chinese case evidence', async () => {
    const buffer = await createScenarioReportDocx(reportModel)
    const documentXml = new AdmZip(buffer).readAsText('word/document.xml')

    expect(Buffer.isBuffer(buffer)).toBe(true)
    expect(buffer.subarray(0, 2).toString()).toBe('PK')
    expect(documentXml).toContain('安全场景分析报告')
    expect(documentXml).toContain('分析输入')
    expect(documentXml).toContain('问题与回答')
    expect(documentXml).toContain('候选事故链')
    expect(documentXml).toContain('案例证据与可追溯依据')
    expect(documentXml).toContain('案例匹配度：0.86')
    expect(documentXml).toContain('案例覆盖率：0.9')
    expect(documentXml).toContain('数据完整度：0.8')
    expect(documentXml).not.toContain('置信度')
    expect(documentXml).toContain('安全屏障评估')
    expect(documentXml).toContain('反应釜超压')
    expect(documentXml).toContain('CASE-001')
  })

  it('only creates an attachment after the explicit report request', async () => {
    const attachments = []
    const router = buildScenarioRouter(createDependencies({
      sendAttachment: (res, filename, buffer) => {
        attachments.push({ filename, buffer })
        res.statusCode = 200
        res.contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        res.contentDisposition = `attachment; filename=\"safety-scenario-analysis-report.docx\"; filename*=UTF-8''${encodeURIComponent(filename)}`
        res.buffer = buffer
      }
    }))

    expect(attachments).toHaveLength(0)
    const res = await request(router, '/api/scenario/report/docx', reportModel)

    expect(attachments).toHaveLength(1)
    expect(attachments[0].filename).toBe('安全场景分析报告.docx')
    expect(res.contentType).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    expect(res.contentDisposition).toContain("filename*=UTF-8''%E5%AE%89")
    expect(Buffer.isBuffer(res.buffer)).toBe(true)
    expect(res.buffer.length).toBeGreaterThan(0)
  })
})
