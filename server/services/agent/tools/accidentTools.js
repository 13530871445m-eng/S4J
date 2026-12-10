import { READ_EXECUTION, ok, unavailable, toEvidenceRef, pickAccidentFields } from './toolHelpers.js'
import { AGENT_ERROR_CODES, AgentError } from '../errors.js'

const SEARCH_LIMIT_MAX = 20

function evidenceRefsForAccident(accidentId, fields) {
  return fields.map((field) => toEvidenceRef(accidentId, field))
}

const ACCIDENT_FIELD_NAMES = [
  '事故名称',
  '事故类型',
  '工艺设备',
  '直接原因',
  '间接原因',
  '事故等级',
  '运营阶段'
]

export function registerAccidentTools(registry, deps) {
  registry.register({
    name: 'accident_get',
    version: '1.0.0',
    description: '按事故 ID 获取事故核心分析字段。',
    inputSchema: {
      type: 'object',
      properties: { accidentId: { type: 'integer', minimum: 1 } },
      required: ['accidentId'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        accidentId: { type: 'integer' },
        事故名称: { type: 'string' },
        事故类型: { type: 'string' },
        工艺设备: { type: 'string' },
        直接原因: { type: 'string' },
        间接原因: { type: 'string' },
        事故等级: { type: 'string' },
        运营阶段: { type: 'string' }
      }
    },
    permission: 'workbench.read',
    risk: 'read',
    execution: READ_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async ({ accidentId }, context) => {
      try {
        if (!Number.isInteger(accidentId) || accidentId <= 0) {
          throw new AgentError(
            AGENT_ERROR_CODES.TOOL_INPUT_INVALID,
            'accidentId 必须是正整数。'
          )
        }
        const resolved = await deps.resolveAccidentReference(context, { accidentId })
        const accident = resolved?.accident
        if (!accident) {
          throw new AgentError(
            AGENT_ERROR_CODES.TOOL_INPUT_INVALID,
            `事故 ${accidentId} 不存在。`
          )
        }
        const data = pickAccidentFields(accident)
        const evidenceRefs = evidenceRefsForAccident(data.accidentId, ACCIDENT_FIELD_NAMES)
        return ok(data, { evidenceRefs })
      } catch (error) {
        return unavailable(error)
      }
    }
  })

  registry.register({
    name: 'accident_search',
    version: '1.0.0',
    description: '按关键词、事故类型或设备筛选事故，最多返回 20 条。',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: { type: 'string' },
        accidentType: { type: 'string' },
        equipment: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: SEARCH_LIMIT_MAX }
      },
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              accidentId: { type: 'integer' },
              事故名称: { type: 'string' },
              事故类型: { type: 'string' }
            }
          }
        },
        total: { type: 'integer' }
      }
    },
    permission: 'workbench.read',
    risk: 'read',
    execution: READ_EXECUTION,
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler: async ({ keyword, accidentType, equipment, limit }, context) => {
      try {
        const all = deps.getAllAccidents(context)
        const safeLimit = Math.min(Math.max(Number(limit) || SEARCH_LIMIT_MAX, 1), SEARCH_LIMIT_MAX)
        const kw = (keyword || '').trim().toLowerCase()
        const typeFilter = (accidentType || '').trim().toLowerCase()
        const equipFilter = (equipment || '').trim().toLowerCase()
        const matches = (all || []).filter((accident) => {
          if (!accident) return false
          if (kw) {
            const name = String(accident['事故名称'] || '').toLowerCase()
            const cause = String(accident['直接原因'] || '').toLowerCase()
            const type = String(accident['事故类型'] || '').toLowerCase()
            const equip = String(accident['工艺设备'] || '').toLowerCase()
            if (!name.includes(kw) && !cause.includes(kw) && !type.includes(kw) && !equip.includes(kw)) return false
          }
          if (typeFilter && String(accident['事故类型'] || '').toLowerCase() !== typeFilter) return false
          if (equipFilter && String(accident['工艺设备'] || '').toLowerCase() !== equipFilter) return false
          return true
        })
        const items = matches.slice(0, safeLimit).map((accident) => {
          const fields = pickAccidentFields(accident)
          return {
            accidentId: fields.accidentId,
            事故名称: fields.事故名称,
            事故类型: fields.事故类型
          }
        })
        const evidenceRefs = items.flatMap((item) =>
          evidenceRefsForAccident(item.accidentId, ['事故名称', '事故类型'])
        )
        return ok({ items, total: items.length }, { evidenceRefs })
      } catch (error) {
        return unavailable(error)
      }
    }
  })
}
