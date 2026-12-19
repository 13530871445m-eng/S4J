// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import WorkbenchResultDrawer from '../WorkbenchResultDrawer.vue'

const bundle = {
  accident: { id: '28', accidentName: '反应釜爆炸事故', accidentType: '爆炸' },
  analysis: {
    status: 'research', severityIndex: 95, riskLevel: '重大风险', source: 'node', keyFactors: ['加热过快'],
    evidence: [{ id: 'case:28:直接原因', sourceRef: 'case:28', sourceField: '直接原因', text: '加热过快', validationStatus: 'research' }],
    limitations: ['尚无独立专家标注集。']
  },
  warning: {
    status: 'research', source: 'simulation',
    snapshot: { sourceType: 'simulation', scenarioId: 'normal', seed: 42, timestamp: '2026-07-13T00:00:00.000Z', quality: 'good', signals: [{ id: 'p1', name: '关键设备压力', value: 1.2, unit: 'MPa', threshold: 1.8, thresholdSource: 'S4J 仿真场景配置 v1', status: 'normal' }] },
    limitations: ['仿真数据不代表现场观测。']
  },
  trace: {
    status: 'research',
    method: 'accimap-statistical',
    source: 'node',
    graph: { nodes: [], edges: [] },
    accimapLayers: [{
      id: 'accimap-layer-1',
      levelId: 1,
      levelLabel: '设备与环境',
      color: '#3b82f6',
      dataStatus: 'available',
      nodes: [{ id: 'accimap:29', label: '设备故障', evidenceRefs: ['case:28:直接原因'], sourceField: '直接原因', validationStatus: 'research' }]
    }],
    retrieval: { status: 'research', method: 'bm25+structured' },
    similarCases: [{ id: '29', name: '安全阀失效爆炸', score: 0.82, components: { bm25: 0.7, sbert: 0, structured: 0.4 } }],
    limitations: ['未启用 BN 后验排序。']
  },
  prediction: { status: 'research', method: 'retrieval-weighted-empirical-distribution', source: 'node', sampleCount: 12, predictions: [{ accidentType: '爆炸', empiricalShare: 0.5, shareInterval: { lower: 0.25, upper: 0.75 }, sampleCount: 6, evidenceRefs: ['case:5'], observedOutcomes: { deaths: { min: 1, max: 2, mean: 1.5 }, injuries: { min: 0, max: 3, mean: 1 } }, mainFactors: { directCauses: [{ value: '安全阀失效', count: 2 }], equipment: [{ value: '反应釜', count: 2 }] }, typicalCases: [{ id: '29', name: '安全阀失效爆炸' }] }], limitations: ['经验占比不代表未来发生概率。'] },
  occurrenceRisk: { status: 'disabled', missing: ['normal-operation-samples', 'exposure-duration', 'prediction-window'], limitations: ['数据门槛不足。'] },
  limitations: ['第一阶段结果需专业人员复核。'],
  deepVerification: { status: 'pending', source: 'python' },
  meta: { algorithmVersion: 'workbench-3.0.0', datasetSignature: 'dataset:test', source: 'node', resultStatus: 'research' }
}

describe('WorkbenchResultDrawer', () => {
  it('shows four readable result tabs, provenance and validation state', async () => {
    const wrapper = mount(WorkbenchResultDrawer, { props: { open: true, bundle } })
    expect(wrapper.text()).toContain('反应釜爆炸事故')
    expect(wrapper.text()).toContain('现场事实')
    expect(wrapper.text()).toContain('研究状态')
    expect(wrapper.findAll('[data-result-tab]')).toHaveLength(4)
    expect(wrapper.text()).not.toContain('置信度')

    await wrapper.findAll('[data-result-tab]')[1].trigger('click')
    expect(wrapper.text()).toContain('仿真数据')
    expect(wrapper.text()).toContain('关键设备压力')
    await wrapper.get('[data-open-graph]').trigger('click')
    expect(wrapper.emitted('open-graph')).toHaveLength(1)
    const archiveButton = wrapper.findAll('button').find((node) => node.text() === '档案闭环')
    expect(archiveButton).toBeTruthy()
    await archiveButton.trigger('click')
    expect(wrapper.emitted('edit-archive')).toHaveLength(1)

    await wrapper.findAll('[data-result-tab]')[2].trigger('click')
    expect(wrapper.text()).toContain('AcciMap 六层溯源链')
    expect(wrapper.text()).toContain('设备故障')
    expect(wrapper.text()).toContain('词面 0.70')
    expect(wrapper.text()).toContain('不是已部署的 GNN 推理')

    await wrapper.findAll('[data-result-tab]')[3].trigger('click')
    expect(wrapper.text()).toContain('设备事故发生概率')
    expect(wrapper.text()).toContain('已禁用')
    expect(wrapper.text()).toContain('死亡 1–2，均值 1.5')
    expect(wrapper.text()).toContain('安全阀失效（2）')
    expect(wrapper.text()).toContain('代表案例：安全阀失效爆炸')
  })

  it('shows the clicked accident name before the analysis bundle arrives', () => {
    const wrapper = mount(WorkbenchResultDrawer, {
      props: {
        open: true,
        bundle: null,
        loading: true,
        preview: { id: '28', accidentName: '反应釜爆炸事故', accidentType: '爆炸' }
      }
    })
    expect(wrapper.text()).toContain('反应釜爆炸事故')
    expect(wrapper.text()).toContain('四项基础分析正在准备')
  })

  it('keeps real and replay provenance visible in the monitoring tab', async () => {
    const realBundle = JSON.parse(JSON.stringify(bundle))
    realBundle.warning.source = 'real'
    realBundle.warning.snapshot.sourceType = 'real'
    realBundle.warning.snapshot.quality = 'degraded'
    const wrapper = mount(WorkbenchResultDrawer, { props: { open: true, bundle: realBundle } })

    await wrapper.findAll('[data-result-tab]')[1].trigger('click')
    expect(wrapper.text()).toContain('现场遥测')
    expect(wrapper.text()).toContain('数据质量：降级')
    expect(wrapper.find('.simulation-banner strong').text()).toBe('现场遥测')
  })
})
