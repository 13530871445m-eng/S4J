import { describe, it, expect } from 'vitest'
import {
  GB6441_CATEGORIES,
  GB6441_CATEGORIES_2025,
  GB6441_INJURY_GRADES_2025,
  GB6441_LEGACY_MAP,
  ACCIDENT_GRADES,
  mapToGB6441Category,
  mapToAccidentGrade,
  mapLegacy1986To2025,
  getCategoryByCode
} from '../config/gb6441Categories.js'

describe('GB6441-2025 类别映射', () => {
  it('GB6441_CATEGORIES_2025 应有 27 类事故类别（26 基本类型 + 1 其他）', () => {
    expect(GB6441_CATEGORIES_2025).toHaveLength(27)
  })

  it('GB6441_CATEGORIES 向后兼容导出也应为 27 项', () => {
    expect(GB6441_CATEGORIES).toHaveLength(27)
  })

  it('应有 4 事故等级（国务院 493 号令）', () => {
    expect(ACCIDENT_GRADES).toHaveLength(4)
  })

  it('应有 4 类伤害程度（GB 6441-2025 第 4.2 条）', () => {
    expect(GB6441_INJURY_GRADES_2025).toHaveLength(4)
    expect(GB6441_INJURY_GRADES_2025.map((g) => g.code)).toEqual([
      'WSA20001', 'WSA20002', 'WSA20003', 'WSA20004'
    ])
  })

  it('WSA 编码规则：序号 1-26 → WSA10001-10026；序号 27 → WSA10099（非 WSA10027）', () => {
    expect(GB6441_CATEGORIES_2025[0].code).toBe('WSA10001')   // 物体打击
    expect(GB6441_CATEGORIES_2025[25].code).toBe('WSA10026')  // 泄漏
    expect(GB6441_CATEGORIES_2025[26].code).toBe('WSA10099')  // 其他（不是 WSA10027!）
    expect(GB6441_CATEGORIES_2025[26].label).toBe('其他')
  })

  it('mapToGB6441Category 应按 2025 类别标签精确匹配', () => {
    expect(mapToGB6441Category('火灾').code).toBe('WSA10009')
    expect(mapToGB6441Category('触电').code).toBe('WSA10006')
    expect(mapToGB6441Category('高处坠落').code).toBe('WSA10010')
    expect(mapToGB6441Category('厂(场)内车辆致害').code).toBe('WSA10002')
    expect(mapToGB6441Category('民用爆炸物品爆炸').code).toBe('WSA10019')
  })

  it('mapToGB6441Category 应按 keywords 模糊匹配（兼容 1986 旧标签）', () => {
    expect(mapToGB6441Category('火灾事故').code).toBe('WSA10009')
    expect(mapToGB6441Category('触电伤害').code).toBe('WSA10006')
    expect(mapToGB6441Category('高空坠落').code).toBe('WSA10010')
    expect(mapToGB6441Category('瓦斯爆炸事故').code).toBe('WSA10016')
    expect(mapToGB6441Category('锅炉爆炸').code).toBe('WSA10014')
  })

  it('mapToGB6441Category 无匹配返回其他(WSA10099)', () => {
    expect(mapToGB6441Category('未知类型').code).toBe('WSA10099')
    expect(mapToGB6441Category('').code).toBe('WSA10099')
    expect(mapToGB6441Category(null).code).toBe('WSA10099')
    expect(mapToGB6441Category(undefined).code).toBe('WSA10099')
  })

  it('mapLegacy1986To2025 应正确映射 1986 → 2025', () => {
    expect(mapLegacy1986To2025('物体打击')).toEqual(['WSA10001'])
    expect(mapLegacy1986To2025('车辆伤害')).toEqual(['WSA10002', 'WSA10003'])
    expect(mapLegacy1986To2025('中毒和窒息')).toEqual(['WSA10023', 'WSA10024'])
  })

  it('mapLegacy1986To2025 1986 删除的 7 类应归入最贴近的新分类', () => {
    expect(mapLegacy1986To2025('冒顶片帮')).toEqual(['WSA10012'])  // 归入坍塌
    expect(mapLegacy1986To2025('透水')).toEqual(['WSA10013'])      // 归入水害
    expect(mapLegacy1986To2025('放炮')).toEqual(['WSA10019'])      // 归入民用爆炸物品爆炸
    expect(mapLegacy1986To2025('火药爆炸')).toEqual(['WSA10019'])  // 归入民用爆炸物品爆炸
    expect(mapLegacy1986To2025('瓦斯爆炸')).toEqual(['WSA10016'])  // 归入可燃气体爆炸
    expect(mapLegacy1986To2025('锅炉爆炸')).toEqual(['WSA10014'])  // 归入容器爆炸
    expect(mapLegacy1986To2025('其他爆炸')).toEqual(['WSA10099'])  // 归入其他
  })

  it('mapLegacy1986To2025 其他伤害 → 其他(WSA10099)', () => {
    expect(mapLegacy1986To2025('其他伤害')).toEqual(['WSA10099'])
  })

  it('getCategoryByCode 应按 WSA 编码返回类别详情', () => {
    const fire = getCategoryByCode('WSA10009')
    expect(fire).not.toBeNull()
    expect(fire.label).toBe('火灾')
    expect(fire.num).toBe(9)

    const other = getCategoryByCode('WSA10099')
    expect(other).not.toBeNull()
    expect(other.label).toBe('其他')
    expect(other.num).toBe(27)

    expect(getCategoryByCode('INVALID')).toBeNull()
  })

  it('GB6441_LEGACY_MAP 应有 20 条 1986 → 2025 映射', () => {
    expect(Object.keys(GB6441_LEGACY_MAP)).toHaveLength(20)
  })

  it('mapToAccidentGrade 应按死亡人数区间匹配（国务院 493 号令）', () => {
    expect(mapToAccidentGrade(0).code).toBe('A')
    expect(mapToAccidentGrade(2).code).toBe('A')
    expect(mapToAccidentGrade(3).code).toBe('B')
    expect(mapToAccidentGrade(9).code).toBe('B')
    expect(mapToAccidentGrade(10).code).toBe('C')
    expect(mapToAccidentGrade(29).code).toBe('C')
    expect(mapToAccidentGrade(30).code).toBe('D')
    expect(mapToAccidentGrade(100).code).toBe('D')
  })

  it('mapToAccidentGrade 处理无效输入', () => {
    // 非有限数（NaN/Infinity）按实现约定降级为 0，归入一般事故
    expect(mapToAccidentGrade(NaN).code).toBe('A')
    expect(mapToAccidentGrade(-1).code).toBe('A')
    expect(mapToAccidentGrade(Infinity).code).toBe('A')
  })
})
