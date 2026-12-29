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

  it('supports consequence_model timeSeconds and crossed flags cleanly', () => {
    const wrapper = mount(ConcentrationChart, {
      props: {
        series: [
          { timeSeconds: 0, cabinetPpm: 0, roomPpm: 0 },
          { timeSeconds: 20, cabinetPpm: 120, roomPpm: 60 }
        ],
        thresholds: [
          { id: 'AEGL-2', label: 'AEGL-2', valuePpm: 50, crossed: true, timeSeconds: 14.5 },
          { id: 'IDLH', label: 'IDLH', valuePpm: 200, crossed: false, timeSeconds: 99 }
        ]
      }
    })

    const legendText = wrapper.get('.legend').text()
    expect(legendText).toContain('AEGL-2: 50 ppm')
    expect(legendText).toContain('越阈 14.5s')
    expect(legendText).toContain('IDLH: 200 ppm')
    expect(legendText).not.toContain('越阈 99s')
  })

  it('draws a cabinet exposure window while keeping uncrossed room thresholds labeled as 未越阈', () => {
    const wrapper = mount(ConcentrationChart, {
      props: {
        series: [
          { timeSeconds: 0, cabinetPpm: 0, roomPpm: 0 },
          { timeSeconds: 6, cabinetPpm: 169, roomPpm: 1.2 },
          { timeSeconds: 12, cabinetPpm: 40, roomPpm: 1.6 }
        ],
        thresholds: [
          { id: 'silane-rel-twa', label: 'REL-TWA', valuePpm: 5, crossed: false, timeSeconds: null },
          { id: 'silane-aegl-3-60m', label: 'AEGL-3', valuePpm: 270, crossed: false, timeSeconds: null }
        ],
        shutdownTimeSeconds: 6
      }
    })

    expect(wrapper.findAll('.risk-window').length).toBe(1)
    expect(wrapper.find('.shutdown-band').exists()).toBe(true)
    expect(wrapper.get('.legend').text()).toContain('未越阈')
    expect(wrapper.get('.legend').text()).not.toContain('越阈 0s')
  })
})
