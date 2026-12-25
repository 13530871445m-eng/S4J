import { isLegacyIndustrialAdaptersEnabled } from '../../../../app/config.js'
import { TELEMETRY_QUALITY, TELEMETRY_SOURCE_TYPE } from '../contract.js'
import { parseTelemetryEndpoint, readJsonEnv } from './endpoint.js'
import { createMqttClient } from './mqttClient.js'
import { createModbusClient } from './modbusClient.js'
import { createOpcUaClient } from './opcuaClient.js'

function signalStatus(value, threshold) {
  if (!Number.isFinite(threshold) || threshold <= 0) return 'unknown'
  if (value >= threshold * 1.2) return 'alarm'
  if (value >= threshold) return 'warning'
  return 'normal'
}

function normalizeSignals(rawSignals, fallbackMap = []) {
  if (Array.isArray(rawSignals) && rawSignals.length) {
    return rawSignals.map((signal) => {
      const value = Number(signal.value)
      const threshold = Number(signal.threshold)
      return {
        id: String(signal.id),
        name: String(signal.name || signal.id),
        value,
        unit: String(signal.unit || '1'),
        threshold: Number.isFinite(threshold) ? threshold : undefined,
        status: signal.status || signalStatus(value, threshold),
        quality: signal.quality || 'good',
        candidateNodes: signal.candidateNodes || []
      }
    })
  }
  return fallbackMap
}

function snapshotFromSignals(providerId, transport, signals) {
  return {
    providerId,
    sourceType: TELEMETRY_SOURCE_TYPE.REAL,
    timestamp: new Date().toISOString(),
    quality: signals.length ? TELEMETRY_QUALITY.GOOD : TELEMETRY_QUALITY.STALE,
    transport,
    signals,
    limitations: ['当前读数来自已配置的现场协议适配器。若现场设备未接通，接口会失败而不会改用仿真值。']
  }
}

export function readTelemetryAdapterConfig(env = process.env) {
  if (!isLegacyIndustrialAdaptersEnabled(env)) {
    return {
      configured: false,
      frozen: true,
      enabled: false,
      transport: null,
      endpoint: null
    }
  }
  const transport = String(env.S4J_TELEMETRY_TRANSPORT || '').trim().toLowerCase()
  const endpoint = String(env.S4J_TELEMETRY_ENDPOINT || '').trim()
  if (!transport || !endpoint) {
    return {
      configured: false,
      frozen: false,
      enabled: true,
      transport: transport || null,
      endpoint: endpoint || null
    }
  }
  return {
    configured: true,
    frozen: false,
    enabled: true,
    transport,
    endpoint,
    topic: String(env.S4J_TELEMETRY_MQTT_TOPIC || 's4j/telemetry'),
    unitId: Number(env.S4J_TELEMETRY_MODBUS_UNIT || 1),
    signalMap: readJsonEnv('S4J_TELEMETRY_SIGNAL_MAP', [], env)
  }
}

export function createConfiguredTelemetryAdapter(env = process.env) {
  if (!isLegacyIndustrialAdaptersEnabled(env)) return null
  const config = readTelemetryAdapterConfig(env)
  if (!config.configured) return null
  if (!['mqtt', 'modbus', 'opcua'].includes(config.transport)) {
    const error = new Error(`不支持的遥测传输：${config.transport}`)
    error.code = 'TELEMETRY_CONFIG_INVALID'
    throw error
  }
  const parsed = parseTelemetryEndpoint(config.transport, config.endpoint)
  const providerId = `${config.transport}-adapter`

  return {
    id: providerId,
    async getCapabilities() {
      return {
        available: true,
        configured: true,
        connected: false,
        sourceType: TELEMETRY_SOURCE_TYPE.REAL,
        transports: [config.transport],
        endpoint: `${parsed.host}:${parsed.port}`,
        limitations: ['已配置现场端点，但默认保持未连接，直到读取快照时才发起真实协议连接。']
      }
    },
    async readSnapshot() {
      if (config.transport === 'mqtt') {
        const client = createMqttClient({
          host: parsed.host,
          port: parsed.port,
          topic: config.topic
        })
        try {
          const payload = JSON.parse(await client.readPayload())
          const signals = normalizeSignals(payload.signals || payload)
          return snapshotFromSignals(providerId, 'mqtt', signals)
        } finally {
          client.close()
        }
      }

      if (config.transport === 'modbus') {
        const client = createModbusClient({
          host: parsed.host,
          port: parsed.port,
          unitId: config.unitId
        })
        const map = Array.isArray(config.signalMap) ? config.signalMap : []
        if (!map.length) throw new Error('Modbus 适配器需要 S4J_TELEMETRY_SIGNAL_MAP。')
        const signals = []
        for (const item of map) {
          const registers = await client.readRegisters({
            address: Number(item.address || 0),
            quantity: 1,
            input: item.input === true
          })
          const scale = Number(item.scale || 1)
          const value = Number(registers[0]) * scale
          signals.push({
            id: item.id,
            name: item.name || item.id,
            value,
            unit: item.unit || '1',
            threshold: item.threshold,
            status: signalStatus(value, Number(item.threshold)),
            quality: 'good'
          })
        }
        return snapshotFromSignals(providerId, 'modbus', signals)
      }

      const client = createOpcUaClient({
        host: parsed.host,
        port: parsed.port,
        endpointUrl: parsed.href.startsWith('opc.tcp:') ? parsed.href : `opc.tcp://${parsed.host}:${parsed.port}`
      })
      const map = Array.isArray(config.signalMap) ? config.signalMap : []
      if (!map.length) throw new Error('OPC UA 适配器需要 S4J_TELEMETRY_SIGNAL_MAP。')
      try {
        await client.connect()
        const values = await client.readValues(map.map((item) => item.nodeId))
        const signals = map.map((item, index) => {
          const value = Number(values[index]?.value)
          if (!Number.isFinite(value)) {
            throw new Error(`OPC UA 节点 ${item.nodeId} 未返回数值。`)
          }
          return {
            id: item.id,
            name: item.name || item.id,
            value,
            unit: item.unit || '1',
            threshold: item.threshold,
            status: signalStatus(value, Number(item.threshold)),
            quality: 'good'
          }
        })
        return snapshotFromSignals(providerId, 'opcua', signals)
      } finally {
        client.close()
      }
    }
  }
}
