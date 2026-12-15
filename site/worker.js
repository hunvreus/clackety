// Only the homepage needs content negotiation. Other paths go directly to assets.
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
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
