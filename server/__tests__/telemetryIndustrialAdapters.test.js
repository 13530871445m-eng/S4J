import net from 'node:net'
import { describe, expect, it } from 'vitest'
import { createConfiguredTelemetryAdapter, readTelemetryAdapterConfig } from '../services/workbench/telemetry/adapters/configuredAdapter.js'
import { parseTelemetryEndpoint } from '../services/workbench/telemetry/adapters/endpoint.js'
import { createRealTelemetryProvider } from '../services/workbench/telemetry/realProvider.js'

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
}

function encodeRemainingLength(length) {
  const bytes = []
  let value = length
  do {
    let encoded = value % 128
    value = Math.floor(value / 128)
    if (value > 0) encoded |= 128
    bytes.push(encoded)
  } while (value > 0)
  return Buffer.from(bytes)
}

function mqttPacket(type, payload) {
  return Buffer.concat([Buffer.from([type]), encodeRemainingLength(payload.length), payload])
}

describe('industrial telemetry adapters', () => {
  it('stays frozen and unconfigured by default unless S4J_ENABLE_LEGACY_INDUSTRIAL_ADAPTERS=1', () => {
    expect(readTelemetryAdapterConfig({})).toMatchObject({ configured: false, frozen: true })
    expect(createConfiguredTelemetryAdapter({})).toBeNull()
    expect(readTelemetryAdapterConfig({
      S4J_TELEMETRY_TRANSPORT: 'mqtt',
      S4J_TELEMETRY_ENDPOINT: 'mqtt://127.0.0.1:1883'
    })).toMatchObject({ configured: false, frozen: true, enabled: false })
    expect(createConfiguredTelemetryAdapter({
      S4J_TELEMETRY_TRANSPORT: 'mqtt',
      S4J_TELEMETRY_ENDPOINT: 'mqtt://127.0.0.1:1883'
    })).toBeNull()
  })

  it('rejects unsupported endpoint protocols', () => {
    expect(() => parseTelemetryEndpoint('mqtt', 'http://example.local')).toThrow(/协议/)
  })

  it('reads a real MQTT payload from a local broker instead of inventing values', async () => {
    const server = net.createServer((socket) => {
      socket.on('data', (chunk) => {
        const type = chunk[0] >> 4
        if (type === 1) socket.write(Buffer.from([0x20, 0x02, 0x00, 0x00]))
        if (type === 8) {
          const topic = Buffer.from('s4j/telemetry')
          const body = Buffer.from(JSON.stringify({
            signals: [{ id: 'pressure', name: '关键设备压力', value: 1.42, unit: 'MPa', threshold: 1.6, status: 'normal' }]
          }))
          const payload = Buffer.concat([Buffer.from([0, topic.length]), topic, body])
          socket.write(mqttPacket(0x30, payload))
        }
      })
    })
    const port = await listen(server)
    const adapter = createConfiguredTelemetryAdapter({
      S4J_ENABLE_LEGACY_INDUSTRIAL_ADAPTERS: '1',
      S4J_TELEMETRY_TRANSPORT: 'mqtt',
      S4J_TELEMETRY_ENDPOINT: `mqtt://127.0.0.1:${port}`,
      S4J_TELEMETRY_MQTT_TOPIC: 's4j/telemetry'
    })
    const snapshot = await adapter.readSnapshot()
    expect(snapshot.sourceType).toBe('real')
    expect(snapshot.transport).toBe('mqtt')
    expect(snapshot.signals[0]).toMatchObject({ id: 'pressure', value: 1.42 })
    server.close()
  })

  it('reads Modbus holding registers from a local TCP device', async () => {
    const server = net.createServer((socket) => {
      socket.on('data', (chunk) => {
        const response = Buffer.alloc(11)
        chunk.copy(response, 0, 0, 7)
        response.writeUInt16BE(5, 4)
        response[7] = 3
        response[8] = 2
        response.writeUInt16BE(1420, 9)
        socket.end(response)
      })
    })
    const port = await listen(server)
    const adapter = createConfiguredTelemetryAdapter({
      S4J_ENABLE_LEGACY_INDUSTRIAL_ADAPTERS: '1',
      S4J_TELEMETRY_TRANSPORT: 'modbus',
      S4J_TELEMETRY_ENDPOINT: `127.0.0.1:${port}`,
      S4J_TELEMETRY_SIGNAL_MAP: JSON.stringify([
        { id: 'pressure', name: '关键设备压力', address: 0, unit: 'MPa', scale: 0.001, threshold: 1.6 }
      ])
    })
    const snapshot = await adapter.readSnapshot()
    expect(snapshot.transport).toBe('modbus')
    expect(snapshot.signals[0].value).toBeCloseTo(1.42, 5)
    server.close()
  })

  it('does not fall back to simulation when a configured OPC UA endpoint is unreachable', async () => {
    const adapter = createConfiguredTelemetryAdapter({
      S4J_ENABLE_LEGACY_INDUSTRIAL_ADAPTERS: '1',
      S4J_TELEMETRY_TRANSPORT: 'opcua',
      S4J_TELEMETRY_ENDPOINT: 'opc.tcp://127.0.0.1:1',
      S4J_TELEMETRY_SIGNAL_MAP: JSON.stringify([
        { id: 'pressure', name: '关键设备压力', nodeId: 'ns=2;s=Pressure', unit: 'MPa', threshold: 1.6 }
      ])
    })
    const provider = createRealTelemetryProvider({ adapter })
    await expect(provider.readSnapshot()).rejects.toBeTruthy()
  })
})
