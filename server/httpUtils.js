/**
 * server/httpUtils.js — HTTP 工具函数
 */
import { gzipSync } from 'node:zlib'
import { readFile, writeFile } from 'node:fs/promises'

export const CORS_ORIGIN = String(process.env.S4J_CORS_ORIGIN || '').trim()

export const MAX_BODY_SIZE = 1024 * 1024

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-XSS-Protection': '1; mode=block',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains'
}

export function corsHeaders() {
  const headers = {
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,X-CSRF-Token',
    ...SECURITY_HEADERS
  }
  if (CORS_ORIGIN) {
    headers['Access-Control-Allow-Origin'] = CORS_ORIGIN
    headers['Access-Control-Allow-Credentials'] = 'true'
    headers.Vary = 'Origin'
  }
  return headers
}

export function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload)
  const acceptEncoding = (res.req?.headers?.['accept-encoding'] || '').toLowerCase()
  const canGzip = acceptEncoding.includes('gzip') && body.length > 1024

  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-cache',
    ...corsHeaders()
  }

  if (canGzip) {
    const compressed = gzipSync(body)
    headers['Content-Encoding'] = 'gzip'
    headers['Content-Length'] = compressed.length
    res.writeHead(statusCode, headers)
    res.end(compressed)
  } else {
    headers['Content-Length'] = Buffer.byteLength(body)
    res.writeHead(statusCode, headers)
    res.end(body)
  }
}

export function sendNoContent(res) {
  res.writeHead(204, {
    'Cache-Control': 'private, no-cache',
    ...corsHeaders()
  })
  res.end()
}

export function parseUtf8JsonChunks(chunks) {
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw.trim()) return {}
  try {
    return JSON.parse(raw)
  } catch {
    const error = new Error('请求体不是有效的 JSON。')
    error.code = 'INVALID_JSON'
    error.statusCode = 400
    error.expose = true
    throw error
  }
}

export function readJsonBody(req, maxBytes = MAX_BODY_SIZE) {
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : MAX_BODY_SIZE
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false

    const cleanup = () => {
      if (typeof req.removeListener !== 'function') return
      req.removeListener('data', onData)
      req.removeListener('end', onEnd)
      req.removeListener('error', onError)
    }
    const fail = (error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }
    const onData = (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > limit) {
        const error = new Error(`请求体超过 ${limit / 1024}KB 限制。`)
        error.code = 'BODY_TOO_LARGE'
        error.statusCode = 413
        error.expose = true
        fail(error)
        if (typeof req.resume === 'function') req.resume()
        return
      }
      chunks.push(chunk)
    }
    const onEnd = () => {
      if (settled) return
      settled = true
      cleanup()
      try {
        resolve(parseUtf8JsonChunks(chunks))
      } catch (error) {
        reject(error)
      }
    }
    const onError = (error) => fail(error)

    req.on('data', onData)
    req.on('end', onEnd)
    req.on('error', onError)
  })
}

export async function readJsonFile(filePath, fallback = null) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'))
  } catch {
    return fallback
  }
}

export async function writeJsonFile(filePath, payload) {
  await writeFile(filePath, JSON.stringify(payload, null, 2), 'utf8')
}
