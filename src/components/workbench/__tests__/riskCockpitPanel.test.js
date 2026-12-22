// @vitest-environment happy-dom

import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import RiskCockpitPanel from '../RiskCockpitPanel.vue'

vi.mock('@/services/backendApi.js', () => ({
  fetchTrendForecast: vi.fn(async () => ({
    status: 'ok',
    trend_method: 'holt_winters',
    projections: [
      { year: '2025', count: 118 },
      { year: '2026', count: 121 },
      { year: '2027', count: 119 }
    ]
  }))
}))

const summaryFixture = {
  sampleCount: 516,
  deaths: 21,
  injuries: 43,
  accidentGradeInferenceCount: 12,
  riskDistribution: [
    { level: '一般事故', color: '#eab308', count: 20, percentage: 3.9 },
    { level: '较大事故', color: '#f97316', count: 180, percentage: 34.9 },
    { level: '重大事故', color: '#ef4444', count: 240, percentage: 46.5 },
    { level: '特别重大事故', color: '#991b1b', count: 76, percentage: 14.7 }
  ],
  yearlyTrend: [{ year: 2024, count: 120, averageRiskScore: 66 }],
  riskMatrix: {
    rows: ['1', '3', '6', '10'],
    columns: ['15', '40', '100'],
    cells: [
      {
        row: '6',
        column: '100',
        count: 1,
        accidentIds: ['1'],
        items: [{ id: '1', accidentName: '反应失控事故', accidentType: '爆炸' }]
      },
      {
        row: '3',
        column: '15',
        count: 2,
        accidentIds: ['2', '3'],
        items: [
          { id: '2', accidentName: '储罐泄漏', accidentType: '泄漏' },
          { id: '3', accidentName: '管线破裂', accidentType: '泄漏' }
        ]
      }
    ]
  },
  topAccidents: [{ id: '1', accidentName: '反应失控事故', accidentType: '爆炸', riskLevel: '较大事故', riskScore: 95 }],
  accimapCoverage: { sampleCount: 516, completeCount: 320, completeRate: 62 },
  meta: { source: 'historical-accident-database', algorithmVersion: 'workbench-2.0.2' }
}

describe('RiskCockpitPanel', () => {
  it('keeps a dense yearly trend inside its own chart boundary', () => {
    const yearlyTrend = Array.from({ length: 26 }, (_, index) => ({
      year: 2000 + index,
      count: index + 1,
      averageRiskScore: 66
    }))
    const wrapper = mount(RiskCockpitPanel, {
      props: { summary: { ...summaryFixture, yearlyTrend }, groups: [], loading: false, error: null }
    })
    const source = readFileSync('src/components/workbench/RiskCockpitPanel.vue', 'utf8')

    expect(wrapper.findAll('.trend-bar')).toHaveLength(26)
    expect(wrapper.text()).toContain('2000')
    expect(wrapper.text()).toContain('2025')
    expect(source).toMatch(/\.trend-bars\s*\{[^}]*overflow-x:\s*auto/s)
    expect(source).toMatch(/\.trend-bars\s*\{[^}]*min-width:\s*0/s)
    expect(source).toMatch(/\.trend-bar\s*\{[^}]*flex:\s*1\s+1\s+22px/s)
    expect(source).toMatch(/\.trend-bar\s*\{[^}]*min-width:\s*22px/s)
  })

  it('renders historical risk facts and emits a drilldown accident id', async () => {
    const wrapper = mount(RiskCockpitPanel, {
      props: { summary: summaryFixture, groups: [], loading: false, error: null }
    })

    expect(wrapper.text()).toContain('516')
    expect(wrapper.text()).toContain('历史分析')
    expect(wrapper.text()).toContain('事故等级分布')
    expect(wrapper.text()).toContain('国务院令第493号')
    expect(wrapper.text()).toContain('推测记录：12 条')
    expect(wrapper.text()).toContain('较大事故')
    expect(wrapper.text()).toContain('AcciMap 覆盖率')
    expect(wrapper.text()).toContain('按真实层级达到至少 4 层，来自运行库')
    expect(wrapper.text()).toContain('按历史可能性排序，不是发生概率')
    const swatchStyles = wrapper.findAll('.distribution-swatch').map((node) => node.attributes('style'))
    expect(swatchStyles).toHaveLength(4)
    expect(new Set(swatchStyles).size).toBe(4)
    expect(wrapper.find('[data-matrix-cell="6-100"]').exists()).toBe(true)

    await wrapper.get('[data-matrix-cell="6-100"]').trigger('click')
    expect(wrapper.emitted('select-accident').at(-1)).toEqual(['1'])

    await wrapper.get('[data-matrix-cell="3-15"]').trigger('click')
    expect(wrapper.find('[data-matrix-drilldown]').exists()).toBe(true)
    await wrapper.get('[data-matrix-accident-id="3"]').trigger('click')
    expect(wrapper.emitted('select-accident').at(-1)).toEqual(['3'])

    await wrapper.get('[data-accident-id="1"]').trigger('click')
    expect(wrapper.emitted('select-accident').at(-1)).toEqual(['1'])
  })

  it('describes a selected year with the filters the header actually has', async () => {
    const wrapper = mount(RiskCockpitPanel, {
      props: { summary: summaryFixture, groups: [], loading: false, error: null }
    })
    await wrapper.get('.trend-bar').trigger('click')
    expect(wrapper.text()).toContain('已选中 2024 年 · 120 起事故')
    expect(wrapper.text()).toContain('设备关键词和风险等级')
    expect(wrapper.text()).not.toContain('时间筛选')
  })

  it('extrapolates yearly counts without calling the result an occurrence probability', async () => {
    const wrapper = mount(RiskCockpitPanel, {
      props: {
        summary: {
          ...summaryFixture,
          yearlyTrend: [
            { year: 2023, count: 110, averageRiskScore: 60 },
            { year: 2024, count: 120, averageRiskScore: 66 }
          ]
        },
        groups: [],
        loading: false,
        error: null
      }
    })
    await wrapper.get('.trend-forecast button').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('历史计数外推，不是发生概率')
    expect(wrapper.text()).toContain('2025 年 118 起')
  })
})
