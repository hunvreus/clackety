import { pagePath } from './markdown.js'

// Keep links to the original preview host working after the domain move.
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.hostname === 'www.clackety.dev' || url.hostname === 'clackety.hunvreus.workers.dev') {
      url.host = 'clackety.dev'
      url.protocol = 'https:'
      return Response.redirect(url, 308)
    }
    const path = pagePath(url.pathname, request.headers.get('Accept'))
    if (!path) return env.ASSETS.fetch(request)
    url.pathname = path
    const asset = await env.ASSETS.fetch(new Request(url, request))
    const response = new Response(asset.body, asset)
    response.headers.append('Vary', 'Accept')
    return response
  },
}
