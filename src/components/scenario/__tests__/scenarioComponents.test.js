// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import AccimapChain from '../AccimapChain.vue'
import BarrierAssessmentForm from '../BarrierAssessmentForm.vue'
import BarrierAssessmentResult from '../BarrierAssessmentResult.vue'
import CandidateChainList from '../CandidateChainList.vue'
import WarningAssessmentResult from '../WarningAssessmentResult.vue'
import ScenarioTypeSelector from '../ScenarioTypeSelector.vue'
import TraceEvidenceForm from '../TraceEvidenceForm.vue'
import TraceQuestionCard from '../TraceQuestionCard.vue'

describe('static scenario components', () => {
  it('requires selecting an accident type before trace evaluation', async () => {
    const selector = mount(ScenarioTypeSelector, {
      props: { modelValue: [], types: [{ id: 'explosion', label: '爆炸' }] }
    })
    const form = mount(TraceEvidenceForm, { props: { selectedTypes: [], loading: false } })

    expect(selector.find('.scenario-type-option').exists()).toBe(true)
    expect(form.get('button').text()).toContain('开始事故溯源')
    expect(form.get('button').attributes()).toHaveProperty('disabled')
    await form.get('button').trigger('click')
    expect(form.emitted('evaluate')).toBeUndefined()

    await selector.get('input[type="checkbox"]').setValue(true)
    expect(selector.emitted('update:modelValue')[0]).toEqual([['explosion']])
  })

  it('renders exactly three trace answer choices with stable answer values', async () => {
    const wrapper = mount(TraceQuestionCard, { props: { question: { id: 'q1', text: '是否异常？' } } })
    const choices = wrapper.findAll('button')

    expect(choices.map((choice) => choice.text())).toEqual(['是', '否', '不确定'])
    expect(choices).toHaveLength(3)
    await choices[2].trigger('click')
    expect(wrapper.emitted('answer')[0]).toEqual(['unknown'])
  })

  it('filters nodes below the internal display threshold while rendering every supplied layer', () => {
    const wrapper = mount(AccimapChain, {
      props: {
        nodeDisplayThreshold: 0.5,
        layers: Array.from({ length: 6 }, (_, index) => ({
          id: `layer-${index + 1}`,
          name: `第${index + 1}层`,
          nodes: index === 0
            ? [{ label: '高覆盖证据', confidence: 0.9, evidenceKind: 'case', supportingCaseIds: ['case-1'] }, { label: '低覆盖证据', confidence: 0.2 }]
            : []
        }))
      }
    })

    expect(wrapper.text()).toContain('高覆盖证据')
    expect(wrapper.text()).not.toContain('低覆盖证据')
    expect(wrapper.text()).toContain('该层暂无充分案例证据')
    expect(wrapper.findAll('[data-testid="accimap-layer"]')).toHaveLength(6)
  })

  it('uses evidence-scoped labels instead of generic confidence language', () => {
    const candidates = mount(CandidateChainList, {
      props: {
        candidates: [{
          rank: 1,
          confidence: 0.86,
          caseCount: 1,
          layers: [{
            id: 'equipment',
            name: '设备与工艺',
            nodes: [{ label: '反应釜超压', confidence: 0.9, supportingCaseIds: ['CASE-001'] }]
          }]
        }]
      }
    })
    const barrier = mount(BarrierAssessmentResult, {
      props: {
        result: {
          healthScore: 78,
          confidence: 0.8,
          weakBarriers: [{ name: '联锁保护' }],
          protectionGaps: ['泄压能力不足']
        }
      }
    })

    const renderedText = `${candidates.text()} ${barrier.text()}`
    expect(candidates.text()).toContain('案例证据与可追溯依据')
    expect(candidates.find('.accimap-waterfall').exists()).toBe(true)
    expect(renderedText).toContain('案例匹配度：0.86')
    expect(renderedText).toContain('案例覆盖率：0.9')
    expect(renderedText).toContain('数据完整度：80%')
    expect(barrier.text()).toContain('屏障评估结论')
    expect(renderedText).not.toContain('置信度')
  })

  it('renders the real scenario API layer labels and supporting-case count', () => {
    const wrapper = mount(CandidateChainList, {
      props: {
        candidates: [{
          rank: 1,
          confidence: 0.92,
          support: { matchedCaseIds: ['101', '205'], matchedCaseCount: 2 },
          layers: [{
            levelId: 6,
            levelLabel: '政府与监管层',
            nodes: [{ label: '监管不到位', confidence: 1, caseIds: ['101'] }]
          }]
        }]
      }
    })

    expect(wrapper.text()).toContain('政府与监管层')
    expect(wrapper.text()).toContain('支持案例数：2')
  })

  it('offers only real supporting accidents and emits their IDs', async () => {
    const wrapper = mount(CandidateChainList, {
      props: {
        candidates: [{
          rank: 1,
          support: { matchedCaseIds: ['101', '205'], matchedCaseCount: 2 },
          layers: []
        }]
      }
    })

    expect(wrapper.get('[data-open-accident="101"]').text()).toContain('查看事故')
    await wrapper.get('[data-open-accident="101"]').trigger('click')
    expect(wrapper.emitted('open-accident')).toEqual([['101']])

    const empty = mount(CandidateChainList, { props: { candidates: [{ support: { matchedCaseIds: [] }, layers: [] }] } })
    expect(empty.text()).toContain('暂无可回挂事故')
    expect(empty.find('[data-open-accident]').exists()).toBe(false)
  })

  it('forwards supporting accident events from warning results', async () => {
    const wrapper = mount(WarningAssessmentResult, {
      props: {
        result: {
          status: 'prediction',
          meta: { observedSensorIds: ['pressure'] },
          candidateChains: [{ support: { matchedCaseIds: ['101'] }, layers: [] }]
        }
      }
    })

    await wrapper.get('[data-open-accident="101"]').trigger('click')
    expect(wrapper.emitted('open-accident')).toEqual([['101']])
  })

  it('keeps an explicit trace-result empty state before candidates are generated', () => {
    const wrapper = mount(CandidateChainList, { props: { candidates: [] } })
    expect(wrapper.text()).toContain('尚未生成候选证据链')
    expect(wrapper.text()).toContain('不会补造致因节点')
  })

  it('renders nine distinct barrier controls and evaluates only after clicking 更新结果', async () => {
    const barriers = Array.from({ length: 9 }, (_, index) => ({ id: `barrier-${index + 1}`, name: `屏障${index + 1}` }))
    const wrapper = mount(BarrierAssessmentForm, { props: { barriers, modelValue: {} } })
    const selects = wrapper.findAll('select')

    expect(selects).toHaveLength(9)
    expect(selects[0].find('option[value=""]').exists()).toBe(true)
    expect(selects[0].find('option[value="unknown"]').exists()).toBe(true)
    expect(selects[0].find('option[value=""]').element.value).not.toBe(selects[0].find('option[value="unknown"]').element.value)

    await selects[0].setValue('failed')
    expect(wrapper.emitted('evaluate')).toBeUndefined()
    expect(wrapper.get('button').text()).toContain('评估屏障状态')
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('evaluate')).toHaveLength(1)
  })
})
