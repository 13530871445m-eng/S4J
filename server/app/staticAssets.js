import { createReadStream, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { corsHeaders } from '../httpUtils.js'

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm'
})

function safeJoin(rootDir, requestPath) {
  const decoded = decodeURIComponent(String(requestPath || '/').split('?')[0])
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '')
  const resolved = path.resolve(rootDir, relative)
  const root = path.resolve(rootDir)
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null
  return resolved
}

function sendFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase()
  const stat = statSync(filePath)
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    ...corsHeaders()
  })
  createReadStream(filePath).pipe(res)
}

export function isApiPath(pathname) {
  return String(pathname || '').slice(0, 5) === '/api/'
}

export function createStaticAssetHandler({ distDir, publicDir } = {}) {
  const roots = [distDir, publicDir].filter(Boolean)

  return function serveStaticAsset(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false
    if (isApiPath(pathname)) return false

    for (const root of roots) {
      const candidate = safeJoin(root, pathname)
      if (candidate && existsSync(candidate) && statSync(candidate).isFile()) {
        if (req.method === 'HEAD') {
          res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(candidate).toLowerCase()] || 'application/octet-stream', ...corsHeaders() })
          res.end()
          return true
        }
        sendFile(res, candidate)
        return true
      }
    }

    const indexPath = distDir ? path.join(distDir, 'index.html') : null
    if (indexPath && existsSync(indexPath) && !path.extname(pathname || '')) {
      sendFile(res, indexPath)
      return true
    }
    return false
  }
}
