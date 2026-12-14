import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { switches } from 'clackety'
import metadata from '../demo/metadata.js'
import worker from '../demo/worker.js'

test('static page exposes each switch, consistent metadata and Markdown', () => {
  const plugin = metadata()
  const { html, tags } = plugin.transformIndexHtml(readFileSync('demo/index.html', 'utf8'))
  assert.equal(html.match(/<h1>/g).length, 1)
  assert.deepEqual(
    [...html.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]),
    switches,
  )
  const meta = Object.fromEntries(
    tags
      .filter((t) => t.tag === 'meta')
      .map(({ attrs }) => [attrs.name ?? attrs.property, attrs.content]),
  )
  assert.ok(
    meta.description.length >= 120 && meta.description.length <= 160,
    String(meta.description.length),
  )
  assert.equal(meta['og:image'], meta['twitter:image'])
  assert.equal(meta['og:description'], meta.description)
  const data = JSON.parse(tags.find((t) => t.attrs.type === 'application/ld+json').children)
  assert.equal(data.name, 'Clackety')
  assert.equal(data.url, tags.find((t) => t.attrs.rel === 'canonical').attrs.href)
  assert.equal(data.image, meta['og:image'])
  const files = new Map()
  plugin.generateBundle.call({ emitFile: ({ fileName, source }) => files.set(fileName, source) })
  assert.match(files.get('clackety.md'), /npm install clackety/)
  for (const id of switches) assert.ok(files.get('clackety.md').includes('`' + id + '`'))
})

test('homepage serves Markdown only when explicitly preferred', async () => {
  const ASSETS = { fetch: (request) => new Response(new URL(request.url).pathname) }
  for (const [accept, path] of [
    ['*/*', '/'],
    ['text/html,text/markdown;q=0.5', '/'],
    ['text/markdown;q=0', '/'],
    ['text/markdown', '/clackety.md'],
  ]) {
    const response = await worker.fetch(
      new Request('https://example.org/', { headers: { accept } }),
      { ASSETS },
    )
    assert.equal(await response.text(), path)
    assert.match(response.headers.get('vary'), /Accept/i)
  }
})
