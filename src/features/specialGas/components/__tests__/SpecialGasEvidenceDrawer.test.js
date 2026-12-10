// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import SpecialGasEvidenceDrawer from '../SpecialGasEvidenceDrawer.vue'

describe('special gas evidence drawer', () => {
  it('shows source locator and candidate publication warning', () => {
    const wrapper = mount(SpecialGasEvidenceDrawer, { global: { stubs: { S4jDrawer: { template: '<div><slot /></div>' } } }, props: { open: true, records: [{ id: 'e-1', sourceRef: 'nist-h2', sourceLocator: 'section 1', validationStatus: 'candidate', text: 'Hydrogen' }], selectedRef: 'e-1' } })
    expect(wrapper.text()).toContain('section 1')
    expect(wrapper.text()).toContain('不能支持正式发布')
  })
})
