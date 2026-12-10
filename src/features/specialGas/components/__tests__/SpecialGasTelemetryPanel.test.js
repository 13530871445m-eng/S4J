// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import SpecialGasTelemetryPanel from '../SpecialGasTelemetryPanel.vue'

describe('special gas telemetry panel', () => {
  it('always exposes simulation source metadata', () => {
    const wrapper = mount(SpecialGasTelemetryPanel, { props: { snapshot: { provider: 'simulation', sourceType: 'simulation', quality: 'synthetic', scenarioId: 'connection-leak', seed: 20260714, generatedAt: '2026-07-14T00:00:00.000Z', signals: [] }, loading: false } })
    expect(wrapper.text()).toContain('仿真数据')
    expect(wrapper.text()).toContain('connection-leak')
    expect(wrapper.text()).toContain('20260714')
  })

  it('emits replay validation and shows an explicit replay failure', async () => {
    const wrapper = mount(SpecialGasTelemetryPanel, { props: { snapshot: { sourceType: 'file-replay', signals: [{ recordedAt: '2026-07-15T00:00:00Z', signals: { ppm: 1 } }] }, replayStatus: 'invalid', replayError: '回放样本时间戳无效', loading: false } })
    expect(wrapper.text()).toContain('回放样本时间戳无效')
    await wrapper.get('[data-action="validate-replay"]').trigger('click')
    expect(wrapper.emitted('replay')).toHaveLength(1)
  })
})
