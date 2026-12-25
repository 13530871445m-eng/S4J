// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ConcentrationChart from '../ConcentrationChart.vue'

function longSeries(count) {
  return Array.from({ length: count }, (_, index) => ({
    timeSeconds: index,
    cabinetPpm: index < 1000 ? 50 : 150,
    roomPpm: index * 0.1
  }))
}

describe('special gas concentration chart', () => {
  it('downsamples long series while preserving a readable unit', () => {
    const wrapper = mount(ConcentrationChart, {
      props: {
        series: longSeries(2000),
        thresholds: [{ id: 'warning', valuePpm: 100 }],
        maxPoints: 600
      }
    })
    expect(Number(wrapper.get('svg').attributes('data-point-count'))).toBeLessThanOrEqual(600)
    expect(wrapper.text()).toContain('ppm')
  })

  it('renders axis ticks, dual-curve legend, peak annotations, and dashed threshold lines', () => {
    const wrapper = mount(ConcentrationChart, {
      props: {
        series: [
          { timeSeconds: 0, cabinetPpm: 0, roomPpm: 0 },
          { timeSeconds: 10, cabinetPpm: 240, roomPpm: 35 },
          { timeSeconds: 20, cabinetPpm: 180, roomPpm: 62 },
          { timeSeconds: 30, cabinetPpm: 120, roomPpm: 45 }
        ],
        thresholds: [
          { id: 'IDLH', label: 'IDLH', valuePpm: 50, exceededAtSeconds: 16 }
        ]
      }
    })

    expect(wrapper.findAll('.axis-tick-y').length).toBeGreaterThanOrEqual(4)
    expect(wrapper.findAll('.axis-tick-x').length).toBeGreaterThanOrEqual(4)
    expect(wrapper.find('line.threshold-line').attributes('stroke-dasharray')).toBe('6 4')
    expect(wrapper.find('[data-peak="cabinet"]').text()).toContain('240 ppm')
    expect(wrapper.find('[data-peak="room"]').text()).toContain('62 ppm')
    expect(wrapper.text()).toContain('气柜浓度 (ppm)')
    expect(wrapper.text()).toContain('房间浓度 (ppm)')
    expect(wrapper.text()).toContain('IDLH: 50 ppm')
    expect(wrapper.text()).toContain('越阈 16s')
  })
})
