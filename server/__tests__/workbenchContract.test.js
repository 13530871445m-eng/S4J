import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const overviewModuleUrl = new URL('../services/workbench/overview.js', import.meta.url)
const overviewModulePath = fileURLToPath(overviewModuleUrl)

const accidents = [
  {
    id: 3,
    事故名称: '储罐泄漏事故',
    事故类型: '释放/泄漏',
    时间: '2024.03.02',
    工艺设备: '储罐',
    死亡人数: 0,
    受伤人数: 2,
    D: 80
  },
  {
    id: 2,
    事故名称: '反应釜爆炸事故',
    事故类型: '爆炸',
    时间: '2024.02.01',
    工艺设备: '反应釜',
    死亡人数: 3,
    受伤人数: 1,
    D: 360
  },
  {
    id: 1,
    事故名称: '压缩机爆炸事故',
    事故类型: '爆炸',
    时间: '2023.01.01',
    工艺设备: '压缩机',
    死亡人数: 1,
    受伤人数: 0,
    D: 180
  }
]

describe('workbench overview and accident list contract', () => {
  it('provides a dedicated workbench overview module', () => {
    expect(existsSync(overviewModulePath)).toBe(true)
  })

  it('returns bounded groups and minimal paged accident rows', async () => {
    expect(existsSync(overviewModulePath)).toBe(true)
    if (!existsSync(overviewModulePath)) return

    const { buildOverview, buildAccidentList } = await import(overviewModuleUrl.href)
    const meta = { datasetSignature: 'dataset:test', algorithmVersion: 'workbench-test' }
    const overview = buildOverview(accidents, {}, meta)
    const list = buildAccidentList(accidents, { accidentType: '爆炸', limit: 1 }, meta)

    expect(overview.groups).toHaveLength(2)
    expect(overview.groups[0]).toMatchObject({ accidentType: '爆炸', count: 2 })
    expect(overview.groups.length).toBeLessThanOrEqual(14)
    expect(overview.meta).toMatchObject({ source: 'server', cacheHit: false })

    expect(list.items).toHaveLength(1)
    expect(list.nextCursor).toBe('1')
    expect(list.items[0]).toEqual({
      id: '2',
      accidentName: '反应釜爆炸事故',
      accidentType: '爆炸',
      occurredAt: '2024.02.01',
      riskLevel: '重大风险',
      deaths: 3,
      injuries: 1,
      equipment: '反应釜'
    })
    expect(list.items[0]).not.toHaveProperty('直接原因')
    expect(list.items[0]).not.toHaveProperty('间接原因')
  })

  it('repairs known replacement-character corruption at the DTO boundary without changing source records', async () => {
    expect(existsSync(overviewModulePath)).toBe(true)
    if (!existsSync(overviewModulePath)) return
    const { buildAccidentList, sanitizeWorkbenchText } = await import(overviewModuleUrl.href)
    const source = [{ id: 112, 事故名称: '空分装置事故', 事故类型: '爆炸', 工艺设备: '��分设备', 直接原因: '氢气串��塔内', D: 360 }]
    const result = buildAccidentList(source)

    expect(result.items[0].equipment).toBe('空分设备')
    expect(sanitizeWorkbenchText('氢气串��塔内，造成严重��果')).toBe('氢气串入塔内，造成严重后果')
    expect(source[0].工艺设备).toBe('��分设备')
  })
})
