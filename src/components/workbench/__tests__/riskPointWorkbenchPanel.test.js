// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import RiskPointWorkbenchPanel from '../RiskPointWorkbenchPanel.vue'

const fetchRiskPoints = vi.fn(async () => ({
  items: [{
    id: 'RP-1',
    name: '储罐阀门泄漏',
    engineeringMeasure: '更换密封件',
    bowtieLeft: { threats: [{ label: '密封失效' }] }
  }]
}))
const updateRiskPoint = vi.fn(async () => ({ item: { id: 'RP-1' } }))
const downloadRiskControlReport = vi.fn(async () => {})

vi.mock('@/services/backendApi.js', () => ({
  fetchRiskPoints: (...args) => fetchRiskPoints(...args),
  createRiskPoint: vi.fn(async () => ({ item: { id: 'RP-2' } })),
  updateRiskPoint: (...args) => updateRiskPoint(...args),
  deleteRiskPoint: vi.fn(async () => ({ ok: true }))
}))

vi.mock('@/services/riskControlReport.js', () => ({
  downloadRiskControlReport: (...args) => downloadRiskControlReport(...args)
}))

describe('RiskPointWorkbenchPanel', () => {
  it('lists residual risk, edits an existing point and exports the control report', async () => {
    const wrapper = mount(RiskPointWorkbenchPanel, {
      props: { modelValue: true, canDelete: true }
    })
    await flushPromises()
    expect(wrapper.text()).toContain('储罐阀门泄漏')
    expect(wrapper.text()).toContain('残余风险')
    expect(wrapper.text()).toContain('导出管控清单')

    await wrapper.get('li button').trigger('click')
    expect(wrapper.get('input').element.value).toBe('RP-1')
    expect(wrapper.get('input').attributes('disabled')).toBeDefined()

    const nameInput = wrapper.findAll('input')[1]
    await nameInput.setValue('储罐阀门泄漏-已修订')
    const saveButton = wrapper.findAll('button').find((button) => button.text().includes('更新风险点'))
    await saveButton.trigger('click')
    await flushPromises()
    expect(updateRiskPoint).toHaveBeenCalled()
    expect(updateRiskPoint.mock.calls[0][0]).toBe('RP-1')

    const exportButton = wrapper.findAll('button').find((button) => button.text().includes('导出管控清单'))
    await exportButton.trigger('click')
    await flushPromises()
    expect(downloadRiskControlReport).toHaveBeenCalled()
  })
})
