import { isLegacyIndustrialAdaptersEnabled } from '../../../app/config.js'
import {
  TELEMETRY_SOURCE_TYPE,
  telemetryUnavailableError,
  validateTelemetrySnapshot
} from './contract.js'

export function createRealTelemetryProvider(options = {}) {
  const adapter = options.adapter || null
  const env = options.env || process.env
  const frozen = options.frozen ?? !isLegacyIndustrialAdaptersEnabled(env)
  const providerId = options.providerId || adapter?.id || 'real-telemetry-provider'

  return Object.freeze({
    async getCapabilities() {
      if (!adapter) {
        return {
          providerId,
          available: false,
          frozen,
          sourceType: TELEMETRY_SOURCE_TYPE.REAL,
          configured: false,
          connected: false,
          transports: ['mqtt', 'modbus', 'opcua'],
          limitations: [
            frozen
              ? '手写工业协议适配器（MQTT/Modbus/OPC UA）默认已冻结；如需启用研究验证请设置 S4J_ENABLE_LEGACY_INDUSTRIAL_ADAPTERS=1。'
              : '未配置 S4J_TELEMETRY_TRANSPORT 与 S4J_TELEMETRY_ENDPOINT，真实适配器保持断开。'
          ]
        }
      }
      const capabilities = typeof adapter.getCapabilities === 'function'
        ? await adapter.getCapabilities()
        : {}
      return {
        providerId,
        available: true,
        sourceType: TELEMETRY_SOURCE_TYPE.REAL,
        ...capabilities
      }
    },
    async readSnapshot(context = {}) {
      if (!adapter || typeof adapter.readSnapshot !== 'function') {
        throw telemetryUnavailableError()
      }
      const snapshot = await adapter.readSnapshot(context)
      return validateTelemetrySnapshot({
        ...snapshot,
        providerId: snapshot?.providerId || providerId,
        sourceType: TELEMETRY_SOURCE_TYPE.REAL
      })
    },
    async subscribe(context = {}, onSnapshot) {
      if (!adapter || typeof adapter.subscribe !== 'function') {
        throw telemetryUnavailableError('真实遥测适配器不支持订阅。')
      }
      return adapter.subscribe(context, async (snapshot) => {
        onSnapshot(validateTelemetrySnapshot({
          ...snapshot,
          providerId: snapshot?.providerId || providerId,
          sourceType: TELEMETRY_SOURCE_TYPE.REAL
        }))
      })
    }
  })
}
