// @vitest-environment happy-dom

import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import MonitoringWarningPanel from '../MonitoringWarningPanel.vue'

const snapshot = {
  providerId: 'simulation-provider-v1',
  sourceType: 'simulation',
  quality: 'degraded',
  timestamp: '2026-07-15T00:00:02.000Z',
  signals: [
    { id: 'temperature', name: '关键设备温度', value: 82, unit: '℃', threshold: 75, status: 'warning' },
    { id: 'pressure', name: '关键设备压力', value: 2.2, unit: 'MPa', threshold: 1.8, status: 'alarm' },
    { id: 'gas', name: '可燃气体浓度', value: 14, unit: '%LEL', threshold: 25, status: 'normal' },
    { id: 'flow', name: '循环流量', value: 0, unit: 'm³/h', status: 'unknown' }
  ]
}

const warnings = [{
  id: 1,
  severity: 'alarm',
  state: 'active',
  ruleId: 'threshold',
  firstSeenAt: '2026-07-15T00:00:01.000Z',
  lastSeenAt: snapshot.timestamp,
  signalIds: ['pressure'],
  snapshot,
  candidateNodes: [{
    id: 'accimap:29',
    label: '设备故障',
    evidenceRefs: ['case:28:直接原因'],
    caseSummaries: [{ id: '28', accidentName: '压力异常事故', accidentType: '泄漏' }]
  }]
}]

describe('MonitoringWarningPanel', () => {
  it('renders the simulation selector and emits a scenario change', async () => {
    const wrapper = mount(MonitoringWarningPanel, {
      props: {
        snapshot: { ...snapshot, scenarioId: 'normal', seed: 42, generatedAt: snapshot.timestamp },
        capabilities: {
          providers: [{
            key: 'simulation',
            sourceType: 'simulation',
            scenarioCatalog: [
              { id: 'normal', label: '正常工况', description: '信号在基线附近稳定波动。' },
              { id: 'step-change', label: '工况突变', description: '第 5 个时间点起出现阶跃变化。' }
            ]
          }]
        },
        selectedScenarioId: 'normal'
      }
    })

    expect(wrapper.get('[data-simulation-scenario]').text()).toContain('正常工况')
    await wrapper.get('[data-simulation-scenario] select').setValue('step-change')
    expect(wrapper.emitted('scenario-change')).toEqual([['step-change']])
    expect(wrapper.text()).toContain('场景 ID：normal')
    expect(wrapper.text()).toContain('仿真数据')
    expect(wrapper.text()).toContain('仿真种子：42')
    expect(wrapper.text()).toContain('生成时间：2026-07-15 00:00:02.000')
  })

  it('shows source, quality, trends, warning events and candidate causes', async () => {
    const wrapper = mount(MonitoringWarningPanel, {
      props: {
        snapshot,
        history: [snapshot],
        warnings,
        loading: false,
        connectionState: 'online'
      }
    })

    expect(wrapper.text()).toContain('仿真数据')
    expect(wrapper.text()).toContain('数据质量：降级')
    expect(wrapper.text()).toContain('信号趋势')
    expect(wrapper.text()).toContain('预警事件')
    expect(wrapper.text()).toContain('候选原因')
    expect(wrapper.text()).toContain('设备故障')
    expect(wrapper.text()).toContain('关键设备压力')

    await wrapper.get('[data-ack-warning-id="1"]').trigger('click')
    expect(wrapper.emitted('acknowledge')[0]).toEqual([1])
  })

  it('emits the selected supporting accident and explains missing references', async () => {
    const wrapper = mount(MonitoringWarningPanel, {
      props: {
        snapshot,
        warnings,
        loading: false,
        connectionState: 'online'
      }
    })

    await wrapper.get('[data-open-accident="28"]').trigger('click')
    expect(wrapper.emitted('open-trace')).toEqual([[{ accidentId: '28' }]])

    const emptyWrapper = mount(MonitoringWarningPanel, {
      props: {
        snapshot,
        warnings: [{ ...warnings[0], candidateNodes: [{ id: 'accimap:29', label: '设备故障', caseIds: [], caseSummaries: [] }] }],
        loading: false,
        connectionState: 'online'
      }
    })
    expect(emptyWrapper.text()).toContain('暂无可回挂事故')
    expect(emptyWrapper.find('[data-open-accident]').exists()).toBe(false)
  })

  it('renders keyboard-accessible simulation controls and emits playback actions', async () => {
    const wrapper = mount(MonitoringWarningPanel, {
      props: {
        snapshot: { ...snapshot, sourceType: 'simulation', scenarioId: 'step-change', seed: 42, generatedAt: snapshot.timestamp },
        selectedScenarioId: 'step-change',
        simulationTick: 4,
        playbackState: 'paused',
        simulationError: '上一次读取失败'
      }
    })

    expect(wrapper.get('[data-simulation-controls]').text()).toContain('当前时间点：tick 4')
    expect(wrapper.get('[data-simulation-controls]').text()).toContain('仿真状态：已暂停')
    expect(wrapper.get('[data-simulation-error]').text()).toContain('上一次读取失败')
    await wrapper.get('[data-simulation-action="play"]').trigger('click')
    await wrapper.get('[data-simulation-action="advance"]').trigger('click')
    await wrapper.get('[data-simulation-action="reset"]').trigger('click')
    expect(wrapper.emitted('simulation-play')).toHaveLength(1)
    expect(wrapper.emitted('simulation-advance')).toHaveLength(1)
    expect(wrapper.emitted('simulation-reset')).toHaveLength(1)
    expect(wrapper.get('[data-simulation-action="play"]').attributes('aria-label')).toBe('播放仿真')
  })
})
