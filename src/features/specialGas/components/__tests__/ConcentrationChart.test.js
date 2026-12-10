// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ConcentrationChart from '../ConcentrationChart.vue'

function longSeries(count) { return Array.from({ length: count }, (_, index) => ({ timeSeconds: index, cabinetPpm: index < 1000 ? 50 : 150, roomPpm: index })) }

describe('special gas concentration chart', () => {
  it('downsamples long series while preserving a readable unit', () => {
    const wrapper = mount(ConcentrationChart, { props: { series: longSeries(2000), thresholds: [{ id: 'warning', valuePpm: 100 }], maxPoints: 600 } })
    expect(Number(wrapper.get('svg').attributes('data-point-count'))).toBeLessThanOrEqual(600)
    expect(wrapper.text()).toContain('ppm')
  })
})

