// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { parseAccidentCitation } from '../citationRef.js'
import { parseMarkdown } from '../safeMarkdown.js'
import SafeMarkdown from '@/components/agent/SafeMarkdown.vue'

const sample = [
  '# 事故结论',
  '',
  '直接原因是 **阀门内漏**，详见 `ESD-12`。',
  '',
  '- 上游压力偏高',
  '- 联锁延迟',
  '',
  '1. 复核气柜',
  '2. 核对排风',
  '',
  '> 证据来自运行记录',
  '',
  '| 项目 | 结果 |',
  '| --- | --- |',
  '| 物质 | 氢气 |',
  '',
  '```',
  '<script>alert(1)</script>',
  '```'
].join('\n')

describe('safe markdown', () => {
  it('parses headings, emphasis, lists, quotes, tables and code without treating markup as HTML', () => {
    const blocks = parseMarkdown(sample)
    expect(blocks.map((block) => block.type)).toEqual(['heading', 'paragraph', 'list', 'list', 'quote', 'table', 'code'])
    expect(blocks[1].inlines).toEqual(expect.arrayContaining([
      { type: 'strong', text: '阀门内漏' },
      { type: 'code', text: 'ESD-12' }
    ]))
    expect(blocks[2].ordered).toBe(false)
    expect(blocks[3].ordered).toBe(true)
    expect(blocks[5].header[0][0].text).toBe('项目')
    expect(blocks[6].text).toContain('<script>alert(1)</script>')

    const wrapper = mount(SafeMarkdown, { props: { source: sample + '\n\n<img src=x onerror=alert(1)>' } })
    expect(wrapper.find('script').exists()).toBe(false)
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.text()).toContain('<script>alert(1)</script>')
    expect(wrapper.text()).toContain('<img src=x onerror=alert(1)>')
    expect(wrapper.find('.table-scroll table').exists()).toBe(true)
    expect(wrapper.find('pre code').exists()).toBe(true)
  })

  it('parses a fourth-level heading and a table that follows a paragraph without a blank line', () => {
    const blocks = parseMarkdown([
      '先看结论',
      '#### 处置要点',
      '',
      '段落后直接接表',
      '| 项目 | 结果 |',
      '| --- | --- |',
      '| 物质 | 氢气 |'
    ].join('\n'))
    expect(blocks.map((block) => block.type)).toEqual(['paragraph', 'heading', 'paragraph', 'table'])
    expect(blocks[1]).toMatchObject({ level: 4 })
    expect(blocks[1].inlines[0].text).toBe('处置要点')
    expect(blocks[2].inlines[0].text).toBe('段落后直接接表')
    expect(blocks[3].header[0][0].text).toBe('项目')
    expect(blocks[3].rows[0][1][0].text).toBe('氢气')

    const wrapper = mount(SafeMarkdown, { props: { source: '#### 处置要点' } })
    expect(wrapper.find('h6').text()).toBe('处置要点')
    expect(wrapper.text()).not.toContain('####')
  })

  it('reads a single accident id from citation references', () => {
    expect(parseAccidentCitation('case:28')).toBe('28')
    expect(parseAccidentCitation('accident:28')).toBe('28')
    expect(parseAccidentCitation('事故：15')).toBe('15')
    expect(parseAccidentCitation('案例#7')).toBe('7')
    expect(parseAccidentCitation('设备屏障对比')).toBeNull()
  })
})
