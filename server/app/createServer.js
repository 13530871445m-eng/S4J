import http from 'node:http'

export function createHttpServer(context) {
  return http.createServer((req, res) => context.handleRequest(req, res))
}
