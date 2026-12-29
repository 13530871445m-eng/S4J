// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import SpecialGasScenarioForm from '../SpecialGasScenarioForm.vue'

const validDraft = () => ({ materialId: 'hydrogen-v1', equipmentTemplateId: 'gas-cabinet-v1', leak: { diameter: { value: 2, unit: 'mm' }, upstreamPressure: { value: .8, unit: 'MPa' }, downstreamPressure: { value: 101325, unit: 'Pa' }, temperature: { value: 25, unit: 'C' }, dischargeCoefficient: .72 }, environment: { cabinetVolume: { value: 1.2, unit: 'm3' }, roomVolume: { value: 80, unit: 'm3' }, exhaustFlow: { value: 720, unit: 'm3/h' } }, barriers: { detectorDelaySeconds: 2, shutdownDelaySeconds: 3, tailGasRemovalEfficiency: .8 } })

describe('special gas scenario form', () => {
  it('labels every numeric field with a unit and keeps controls readable', () => {
    const wrapper = mount(SpecialGasScenarioForm, { props: { draft: validDraft(), materials: [{ id: 'hydrogen-v1', name: '氢气' }], equipment: [{ id: 'gas-cabinet-v1', name: '气柜' }] } })
    expect(wrapper.get('label[for="leak-diameter"]').text()).toContain('泄漏孔径')
    expect(wrapper.get('#leak-diameter').attributes('inputmode')).toBe('decimal')
    expect(wrapper.find('[data-unit="mm"]').exists()).toBe(true)
    expect(wrapper.findAll('input').every((input) => input.attributes('aria-label') || input.attributes('id'))).toBe(true)
    expect(wrapper.get('label[for="lopa-common-cause"]').text()).toContain('共因')
  })

  it('emits an updated draft when the leak diameter changes', async () => {
    const wrapper = mount(SpecialGasScenarioForm, { props: { draft: validDraft(), materials: [{ id: 'hydrogen-v1', name: '氢气' }], equipment: [{ id: 'gas-cabinet-v1', name: '气柜' }] } })
    await wrapper.get('#leak-diameter').setValue('0')
    const emitted = wrapper.emitted('update:draft')
    expect(emitted?.length).toBeGreaterThan(0)
    expect(emitted.at(-1)[0].leak.diameter.value).toBe(0)
  })
})

