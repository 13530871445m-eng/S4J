export class Router {
  constructor() {
    this.routes = []
  }

  get(pattern, handler) { this._add('GET', pattern, handler) }
  post(pattern, handler) { this._add('POST', pattern, handler) }
  put(pattern, handler) { this._add('PUT', pattern, handler) }
  patch(pattern, handler) { this._add('PATCH', pattern, handler) }
  delete(pattern, handler) { this._add('DELETE', pattern, handler) }

  _add(method, pattern, handler) {
    this.routes.push({ method, pattern, handler })
  }

  resolve(method, pathname) {
    for (const route of this.routes) {
      if (route.method !== method) continue
      const match = this._match(route.pattern, pathname)
      if (match !== null) return { handler: route.handler, params: match }
    }
    return null
  }

  _match(pattern, pathname) {
    if (!pattern.includes(':')) {
      return pattern === pathname ? {} : null
    }
    const pParts = pattern.split('/')
    const gParts = pathname.split('/')
    if (pParts.length !== gParts.length) return null
    const params = {}
    for (let i = 0; i < pParts.length; i++) {
      if (pParts[i].startsWith(':')) {
        params[pParts[i].slice(1)] = decodeURIComponent(gParts[i])
      } else if (pParts[i] !== gParts[i]) {
        return null
      }
    }
    return params
  }

  parsePagination(url) {
    const rawOffset = url.searchParams.get('offset')
    const rawLimit = url.searchParams.get('limit')
    const offset = Math.max(0, Number.isFinite(Number(rawOffset)) ? Number(rawOffset) : 0)
    const limit = rawLimit !== null
      ? Math.max(1, Math.min(1000, Number.isFinite(Number(rawLimit)) ? Number(rawLimit) : 1))
      : 0
    return { offset, limit }
  }
}
