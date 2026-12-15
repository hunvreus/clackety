// Keep links to the original preview host working after the domain move.
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.hostname === 'www.clackety.dev' || url.hostname === 'clackety.hunvreus.workers.dev') {
      url.host = 'clackety.dev'
      url.protocol = 'https:'
      return Response.redirect(url, 308)
    }
    if (url.pathname !== '/') return env.ASSETS.fetch(request)
    let markdown = 0
    let html = 0
    for (const range of (request.headers.get('Accept') || '').toLowerCase().split(',')) {
      const [type, ...params] = range.trim().split(';')
      const q = Number(params.find((p) => p.trim().startsWith('q='))?.split('=')[1] ?? 1)
      if (type === 'text/markdown') markdown = q
      if (type === 'text/html') html = q
    }
    if (markdown > html) url.pathname = '/clackety.md'
    const asset = await env.ASSETS.fetch(new Request(url, request))
    const response = new Response(asset.body, asset)
    response.headers.append('Vary', 'Accept')
    return response
  },
}
