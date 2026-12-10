// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import AlgorithmValidationPanel from '../AlgorithmValidationPanel.vue'

vi.mock('@/services/workbenchApi.js', () => ({
  fetchWorkbenchTrust: vi.fn(async () => ({
    sources: [{ id: 'source-1', title: '来源', level: 'A', scope: '范围' }],
    models: [
      { id: 'retrieval', version: '1.0.0', method: '检索', releaseStatus: 'research', validationReportId: null },
      { id: 'trace', version: '1.0.0', method: '溯源', releaseStatus: 'internally-validated', validationReportId: 'report-1' },
      { id: 'risk', version: '0.1.0', method: '风险', releaseStatus: 'disabled', validationReportId: null },
      { id: 'reviewed', version: '1.0.0', method: '已复核', releaseStatus: 'qualified', validationReportId: 'report-2' }
    ]
  }))
}))

describe('algorithm validation panel', () => {
  it('counts release states with the shared Chinese labels', async () => {
    const wrapper = mount(AlgorithmValidationPanel, { props: { modelValue: true } })
    await flushPromises()

    expect(wrapper.text()).toContain('已通过验证')
    expect(wrapper.text()).toContain('内部验证通过')
    expect(wrapper.text()).toContain('研究状态')
    expect(wrapper.text()).toContain('已禁用')
    expect(wrapper.text()).not.toContain('internally-validated')
    expect(wrapper.text()).not.toContain('qualified')
    expect(wrapper.text()).toContain('验证报告：report-1')
    expect(wrapper.text()).toContain('验证报告：尚无')
  })
})
