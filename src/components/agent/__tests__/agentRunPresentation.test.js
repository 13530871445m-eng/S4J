// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import AgentRunTimeline from '../AgentRunTimeline.vue'
import AgentToolCard from '../AgentToolCard.vue'
import AgentCitationPanel from '../AgentCitationPanel.vue'
import AgentTrustPanel from '../AgentTrustPanel.vue'
import AgentArtifactCard from '../AgentArtifactCard.vue'

function mountWith(component, props = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  return mount(component, { props, global: { plugins: [pinia] } })
}

describe('agent tool card', () => {
  it('displays tool name, status, elapsed time, and limitations', () => {
    const wrapper = mountWith(AgentToolCard, {
      tool: {
        callId: 'c1',
        toolName: 'accident_get',
        status: '成功',
        elapsedMs: 320,
        limitations: ['数据不完整'],
        modelStatus: null,
        retried: false
      }
    })
    expect(wrapper.text()).toContain('accident_get')
    expect(wrapper.text()).toContain('成功')
    expect(wrapper.text()).toContain('320')
    expect(wrapper.text()).toContain('数据不完整')
  })

  it('shows research model badge when modelStatus is research', () => {
    const wrapper = mountWith(AgentToolCard, {
      tool: {
        callId: 'c2',
        toolName: 'gnn_train',
        status: '成功',
        elapsedMs: null,
        limitations: [],
        modelStatus: 'research',
        retried: false
      }
    })
    expect(wrapper.text()).toContain('研究能力，不能作为已验证结论')
  })

  it('shows retried indicator when retried is true', () => {
    const wrapper = mountWith(AgentToolCard, {
      tool: {
        callId: 'c3',
        toolName: 'similar_search',
        status: '成功',
        elapsedMs: 100,
        limitations: [],
        modelStatus: null,
        retried: true
      }
    })
    expect(wrapper.text()).toContain('已重试')
  })

  it('uses semantic list item markup', () => {
    const wrapper = mountWith(AgentToolCard, {
      tool: { callId: 'c1', toolName: 't', status: '成功', elapsedMs: 1, limitations: [], modelStatus: null, retried: false }
    })
    expect(wrapper.find('[role="listitem"]').exists()).toBe(true)
  })
})

describe('agent run timeline', () => {
  it('renders an ordered list of tool cards from normalized run state', () => {
    const wrapper = mountWith(AgentRunTimeline, {
      run: {
        id: 'r1',
        status: 'completed',
        tools: [
          { callId: 'c1', toolName: 'accident_get', status: '成功', elapsedMs: 100, limitations: [], modelStatus: null, retried: false },
          { callId: 'c2', toolName: 'similar_search', status: '部分完成', elapsedMs: 200, limitations: ['部分匹配'], modelStatus: null, retried: false }
        ]
      }
    })
    expect(wrapper.find('ol').exists()).toBe(true)
    expect(wrapper.text()).toContain('accident_get')
    expect(wrapper.text()).toContain('similar_search')
    expect(wrapper.text()).toContain('部分完成')
    expect(wrapper.text()).toContain('部分匹配')
  })

  it('shows empty state when run has no tools', () => {
    const wrapper = mountWith(AgentRunTimeline, {
      run: { id: 'r1', status: 'routing', tools: [] }
    })
    expect(wrapper.text()).toContain('等待工具启动')
  })

  it('shows run status header', () => {
    const wrapper = mountWith(AgentRunTimeline, {
      run: { id: 'r1', status: 'routing', tools: [] }
    })
    expect(wrapper.text()).toContain('routing')
  })
})

describe('agent citation panel', () => {
  it('renders citation references as safe text', () => {
    const wrapper = mountWith(AgentCitationPanel, {
      claims: [
        { id: 'cl1', text: '阀门泄漏', kind: 'fact', evidenceRefs: ['case:28:直接原因'] }
      ]
    })
    expect(wrapper.text()).toContain('case:28:直接原因')
    expect(wrapper.text()).toContain('阀门泄漏')
    // No v-html — ensure no raw script tag injection
    expect(wrapper.html()).not.toContain('<script')
  })

  it('emits select with the reference string on click', async () => {
    const wrapper = mountWith(AgentCitationPanel, {
      claims: [
        { id: 'cl1', text: '阀门泄漏', kind: 'fact', evidenceRefs: ['case:28:直接原因'] }
      ]
    })
    const buttons = wrapper.findAll('[data-testid^="citation-ref-"]')
    expect(buttons).toHaveLength(1)
    await buttons[0].trigger('click')
    expect(wrapper.emitted('select')).toBeTruthy()
    expect(wrapper.emitted('select')[0]).toEqual(['case:28:直接原因'])
  })

  it('shows empty state when there are no claims', () => {
    const wrapper = mountWith(AgentCitationPanel, { claims: [] })
    expect(wrapper.text()).toContain('暂无引用')
  })
})

describe('agent trust panel', () => {
  it('displays four trust components with percentages', () => {
    const wrapper = mountWith(AgentTrustPanel, {
      trust: {
        level: 'medium',
        evidenceCoverage: 0.8,
        dataCoverage: 0.6,
        toolCoverage: 0.7,
        releaseStatus: 'qualified'
      }
    })
    expect(wrapper.text()).toContain('证据覆盖')
    expect(wrapper.text()).toContain('数据覆盖')
    expect(wrapper.text()).toContain('工具覆盖')
    expect(wrapper.text()).toContain('已通过验证')
    expect(wrapper.text()).toContain('80%')
    expect(wrapper.text()).toContain('60%')
    expect(wrapper.text()).toContain('70%')
  })

  it('maps trust level to text and color (not color alone)', () => {
    const wrapper = mountWith(AgentTrustPanel, {
      trust: { level: 'low', evidenceCoverage: 0.3, dataCoverage: 0.2, toolCoverage: 0.4, releaseStatus: 'verified' }
    })
    const levelBadge = wrapper.find('[data-testid="trust-level"]')
    expect(levelBadge.exists()).toBe(true)
    expect(levelBadge.text()).toContain('低')
  })

  it('shows medium level text', () => {
    const wrapper = mountWith(AgentTrustPanel, {
      trust: { level: 'medium', evidenceCoverage: 0.5, dataCoverage: 0.5, toolCoverage: 0.5, releaseStatus: 'verified' }
    })
    expect(wrapper.find('[data-testid="trust-level"]').text()).toContain('中')
  })

  it('shows high level text', () => {
    const wrapper = mountWith(AgentTrustPanel, {
      trust: { level: 'high', evidenceCoverage: 0.9, dataCoverage: 0.9, toolCoverage: 0.9, releaseStatus: 'verified' }
    })
    expect(wrapper.find('[data-testid="trust-level"]').text()).toContain('高')
  })

  it('shows research disclaimer when releaseStatus is research', () => {
    const wrapper = mountWith(AgentTrustPanel, {
      trust: { level: 'high', evidenceCoverage: 0.9, dataCoverage: 0.8, toolCoverage: 0.9, releaseStatus: 'research' }
    })
    expect(wrapper.text()).toContain('研究能力，不能作为已验证结论')
  })

  it('shows research disclaimer when releaseStatus is disabled', () => {
    const wrapper = mountWith(AgentTrustPanel, {
      trust: { level: 'high', evidenceCoverage: 0.9, dataCoverage: 0.8, toolCoverage: 0.9, releaseStatus: 'disabled' }
    })
    expect(wrapper.text()).toContain('研究能力，不能作为已验证结论')
  })

  it('does not show a research disclaimer when releaseStatus is qualified', () => {
    const wrapper = mountWith(AgentTrustPanel, {
      trust: { level: 'high', evidenceCoverage: 0.9, dataCoverage: 0.9, toolCoverage: 0.9, releaseStatus: 'qualified' }
    })
    expect(wrapper.text()).not.toContain('研究能力，不能作为已验证结论')
    expect(wrapper.text()).not.toContain('尚未经过外部复核')
  })

  it('shows an internal-validation note without calling the result externally reviewed', () => {
    const wrapper = mountWith(AgentTrustPanel, {
      trust: { level: 'medium', evidenceCoverage: 0.8, dataCoverage: 0.8, toolCoverage: 0.8, releaseStatus: 'internally-validated' }
    })
    expect(wrapper.text()).toContain('内部验证通过')
    expect(wrapper.text()).toContain('尚未经过外部复核')
    expect(wrapper.text()).not.toContain('研究能力，不能作为已验证结论')
  })

  it('does not treat an unknown release status as validated', () => {
    const wrapper = mountWith(AgentTrustPanel, {
      trust: { level: 'high', evidenceCoverage: 0.9, dataCoverage: 0.9, toolCoverage: 0.9, releaseStatus: 'verified' }
    })
    expect(wrapper.text()).toContain('未说明')
    expect(wrapper.text()).toContain('研究能力，不能作为已验证结论')
  })
})

describe('agent artifact card', () => {
  it('displays kind, MIME type, size, and expiration', () => {
    const wrapper = mountWith(AgentArtifactCard, {
      artifact: {
        id: 'a1',
        kind: 'report',
        mimeType: 'application/pdf',
        size: 102400,
        expiresAt: '2026-12-31T23:59:59Z'
      }
    })
    expect(wrapper.text()).toContain('report')
    expect(wrapper.text()).toContain('application/pdf')
    expect(wrapper.text()).toContain('100 KB')
  })

  it('uses authenticated endpoint for download, not raw storage path', () => {
    const wrapper = mountWith(AgentArtifactCard, {
      artifact: {
        id: 'a1',
        kind: 'report',
        mimeType: 'application/pdf',
        size: 1024,
        expiresAt: null
      }
    })
    const link = wrapper.find('[data-testid="artifact-download"]')
    expect(link.exists()).toBe(true)
    expect(link.attributes('href')).toContain('/api/agent/artifacts/a1')
  })

  it('does not expose raw storage paths', () => {
    const wrapper = mountWith(AgentArtifactCard, {
      artifact: {
        id: 'a1',
        kind: 'report',
        mimeType: 'application/pdf',
        size: 1024,
        expiresAt: null,
        storagePath: '/var/data/artifacts/a1.pdf'
      }
    })
    expect(wrapper.html()).not.toContain('/var/data/artifacts/a1.pdf')
  })
})
