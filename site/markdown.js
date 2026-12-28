// Only the two HTML pages have alternate representations.
export function pagePath(pathname, accept) {
  if (pathname !== '/' && pathname !== '/privacy') return null
  let markdown = 0
  let html = 0
  for (const range of (accept || '').toLowerCase().split(',')) {
    const [type, ...params] = range.trim().split(';')
    const q = Number(params.find((p) => p.trim().startsWith('q='))?.split('=')[1] ?? 1)
    if (type === 'text/markdown') markdown = q
    if (type === 'text/html') html = q
  }
  if (!(markdown > html)) return pathname
  return pathname === '/' ? '/clackety.md' : '/privacy.md'
}
