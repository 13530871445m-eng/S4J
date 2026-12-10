import { describe, expect, it } from 'vitest'

import { buildAccidentFromReportText } from '../reportImportService.js'

describe('reportImportService', () => {
  it('builds an accident record from a chemical accident report text', () => {
    const reportText = `
2024年5月12日，江苏省某精细化工有限公司硝化车间反应釜发生爆炸事故。
事故造成2人死亡、5人受伤，直接经济损失约380万元。
直接原因：操作人员在升温过程中违规操作，导致反应釜超温超压。
间接原因：企业安全管理制度不完善，岗位培训不足，设备缺乏定期检维修。
涉及设备：硝化反应釜。
所在车间：硝化车间。
工程技术措施：设置联锁切断与泄压装置。
管理措施：完善变更管理和特殊作业审批。
培训教育措施：开展反应失控专题培训。
应急处置措施：组织现场疏散并启动综合应急预案。
`

    const result = buildAccidentFromReportText({
      text: reportText,
      fileName: '2024-05-12-jiangsu-report.pdf'
    })

    expect(result.事故名称).toContain('爆炸事故')
    expect(result.事故类型).toBe('爆炸')
    expect(result.省份).toBe('江苏省')
    expect(result.涉及单位).toContain('精细化工')
    expect(result.死亡人数).toBe(2)
    expect(result.受伤人数).toBe(5)
    expect(result.经济损失).toBe('380')
    expect(result.工艺设备).toContain('反应釜')
    expect(result.直接原因).toContain('违规操作')
    expect(result.间接原因).toContain('培训不足')
    expect(result.accimapCauseRecords.length).toBeGreaterThan(0)
    expect(result.accimapCauseRecords.some((item) => item.source === 'report-import')).toBe(true)
    expect(result.trainingMeasure).toContain('专题培训')
    expect(result.managementMeasure).toContain('变更管理')
    expect(result.emergencyMeasure).toContain('应急预案')
    expect(result.url).toBe('2024-05-12-jiangsu-report.pdf')
  })
})
