// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import SpecialGasValidationReview from '../SpecialGasValidationReview.vue'

describe('special gas validation review page', () => {
  it('hides answers before review and disables incomplete evidence submission', () => {
    const wrapper = mount(SpecialGasValidationReview, { props: { packet: { caseId: 'case-1', scenario: { scenarioType: 'micro-leak' } }, saving: false } })
    expect(wrapper.text()).not.toContain('algorithmOutput')
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
  })

  it('lists cases, opens the selected case and submits the complete annotation schema', async () => {
    const wrapper = mount(SpecialGasValidationReview, {
      props: {
        cases: [{ caseId: 'case-1', materialId: 'hydrogen-v1', scenario: { scenarioType: 'micro-leak' } }, { caseId: 'case-2', materialId: 'silane-v1', scenario: { scenarioType: 'exhaust-failure' } }],
        packet: { caseId: 'case-1', materialId: 'hydrogen-v1', scenario: { scenarioType: 'micro-leak' }, reviewStatus: 'pending' },
        saving: false
      }
    })
    await wrapper.get('[data-case-id="case-2"]').trigger('click')
    expect(wrapper.emitted('open-case')?.[0]).toEqual(['case-2'])

    await wrapper.get('[name="scenarioUsability"]').setValue('usable')
    await wrapper.get('[name="failureModes"]').setValue('connection leak')
    await wrapper.get('[name="hazopDeviation"]').setValue('more pressure')
    await wrapper.get('[name="barrierIndependence"]').setValue('reviewed')
    await wrapper.get('[name="lopaQuantifiability"]').setValue('not-quantifiable')
    await wrapper.get('[name="fmea"]').setValue('connection leak')
    await wrapper.get('[name="hazop"]').setValue('more pressure')
    await wrapper.get('[name="lopa"]').setValue('not-quantifiable')
    await wrapper.get('[name="evidenceRefs"]').setValue('source-1')
    await wrapper.get('[name="certainty"]').setValue('medium')
    await wrapper.get('[name="uncertaintyReasons"]').setValue('candidate source')
    await wrapper.get('[name="rationale"]').setValue('依据场景记录完成复核')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('submit')?.[0][0]).toMatchObject({ scenarioUsability: 'usable', evidenceRefs: ['source-1'], rationale: '依据场景记录完成复核' })
  })

  it('renders safely before a case packet is loaded and moves with arrow keys', async () => {
    const wrapper = mount(SpecialGasValidationReview, {
      props: {
        cases: [{ caseId: 'case-1', materialId: 'hydrogen-v1' }, { caseId: 'case-2', materialId: 'silane-v1' }],
        packet: null,
        saving: false
      }
    })
    expect(wrapper.text()).toContain('请选择案例')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    expect(wrapper.emitted('open-case')?.[0]).toEqual(['case-1'])
  })

  it('keeps all decision controls immutable after a review conflict', () => {
    const wrapper = mount(SpecialGasValidationReview, { props: { packet: { caseId: 'case-1', reviewStatus: 'reviewed', userDecision: { rationale: '已复核' } }, immutable: true, saving: false } })
    expect(wrapper.get('[name="rationale"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('不可变')
  })
})
