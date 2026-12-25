// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import SpecialGasTelemetryPanel from '../SpecialGasTelemetryPanel.vue'

describe('special gas telemetry panel', () => {
  it('always exposes simulation source metadata and emits load-simulation', async () => {
    const wrapper = mount(SpecialGasTelemetryPanel, {
      props: {
        snapshot: {
          provider: 'simulation',
          sourceType: 'simulation',
          quality: 'synthetic',
          scenarioId: 'connection-leak',
          seed: 20260714,
          generatedAt: '2026-07-14T00:00:00.000Z',
          signals: []
        },
        loading: false
      }
    })
    expect(wrapper.text()).toContain('仿真数据')
    expect(wrapper.text()).toContain('connection-leak')
    expect(wrapper.text()).toContain('20260714')

    await wrapper.get('[data-action="load-simulation"]').trigger('click')
    expect(wrapper.emitted('load-simulation')).toHaveLength(1)
  })

  it('renders structured signal cards instead of raw JSON.stringify and emits replay validation', async () => {
    const wrapper = mount(SpecialGasTelemetryPanel, {
      props: {
        snapshot: {
          sourceType: 'file-replay',
          signals: [{ recordedAt: '2026-07-15T00:00:00Z', signals: { ppm: 1.5, exhaustFlow: 710 } }]
        },
        replayStatus: 'invalid',
        replayError: '回放样本时间戳无效',
        loading: false
      }
    })
    expect(wrapper.text()).toContain('回放样本时间戳无效')
    expect(wrapper.text()).toContain('2026-07-15T00:00:00Z')
    expect(wrapper.text()).toContain('ppm')
    expect(wrapper.text()).toContain('1.5')
    expect(wrapper.text()).not.toContain('{"recordedAt"')
    expect(wrapper.findAll('.signal-card')).toHaveLength(1)

    await wrapper.get('[data-action="validate-replay"]').trigger('click')
    expect(wrapper.emitted('replay')).toHaveLength(1)
  })

  it('parses local JSON and CSV replay files and emits load-file-replay', async () => {
    const wrapper = mount(SpecialGasTelemetryPanel, {
      props: { snapshot: { sourceType: 'simulation', signals: [] }, loading: false }
    })
    const input = wrapper.get('[data-action="replay-file-input"]')
    const csvFile = {
      name: 'replay.csv',
      type: 'text/csv',
      text: async () => 'recordedAt,cabinetPpm,roomPpm\n2026-07-15T00:00:00Z,12.5,0.8\n2026-07-15T00:00:05Z,24,1.6'
    }
    Object.defineProperty(input.element, 'files', { value: [csvFile], configurable: true })
    await input.trigger('change')

    const emitted = wrapper.emitted('load-file-replay')
    expect(emitted).toHaveLength(1)
    expect(emitted[0][0]).toEqual({
      filename: 'replay.csv',
      samples: [
        { recordedAt: '2026-07-15T00:00:00Z', signals: { cabinetPpm: 12.5, roomPpm: 0.8 } },
        { recordedAt: '2026-07-15T00:00:05Z', signals: { cabinetPpm: 24, roomPpm: 1.6 } }
      ]
    })
  })
})
