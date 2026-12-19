const ALLOWED_PROTOCOLS = Object.freeze({
  mqtt: new Set(['mqtt:', 'tcp:']),
  modbus: new Set(['modbus:', 'tcp:']),
  opcua: new Set(['opc.tcp:', 'tcp:'])
})

export function parseTelemetryEndpoint(transport, endpoint) {
  const raw = String(endpoint || '').trim()
  if (!raw) {
    const error = new Error('未配置遥测端点。')
    error.code = 'TELEMETRY_ADAPTER_UNAVAILABLE'
    throw error
  }

  const withProtocol = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)
    ? raw
    : `${transport === 'opcua' ? 'opc.tcp' : transport}://${raw}`

  let url
  try {
    url = new URL(withProtocol)
  } catch {
    const error = new Error(`遥测端点无法解析：${raw}`)
    error.code = 'TELEMETRY_ENDPOINT_INVALID'
    throw error
  }

  const allowed = ALLOWED_PROTOCOLS[transport]
  if (!allowed || !allowed.has(url.protocol)) {
    const error = new Error(`遥测端点协议不受支持：${url.protocol}`)
    error.code = 'TELEMETRY_ENDPOINT_INVALID'
    throw error
  }
  if (!url.hostname) {
    const error = new Error('遥测端点缺少主机名。')
    error.code = 'TELEMETRY_ENDPOINT_INVALID'
    throw error
  }

  const defaultPort = transport === 'mqtt' ? 1883 : transport === 'modbus' ? 502 : 4840
  return {
    transport,
    href: url.href,
    host: url.hostname,
    port: Number(url.port || defaultPort),
    pathname: url.pathname || '',
    username: url.username ? decodeURIComponent(url.username) : '',
    password: url.password ? decodeURIComponent(url.password) : ''
  }
}

export function readJsonEnv(name, fallback, env = process.env) {
  const raw = String(env[name] || '').trim()
  if (!raw) return fallback
  try {
    return JSON.parse(raw)
  } catch {
    const error = new Error(`${name} 不是合法 JSON。`)
    error.code = 'TELEMETRY_CONFIG_INVALID'
    throw error
  }
}
