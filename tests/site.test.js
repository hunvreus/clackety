import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { switches } from 'clackety'
import assets from '../site/assets.js'
import metadata from '../site/metadata.js'
import worker from '../site/worker.js'

test('static page exposes each switch, consistent metadata and Markdown', () => {
  const plugin = metadata()
  const { html, tags } = plugin.transformIndexHtml(readFileSync('site/index.html', 'utf8'))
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
  assert.equal(meta['og:url'], 'https://clackety.dev/')
  assert.match(meta['og:image'], /^https:\/\/clackety\.dev\/social-card\.jpg\?v=[a-f0-9]{12}$/)
  assert.equal(meta['og:image'], meta['twitter:image'])
  assert.equal(meta['og:description'], meta.description)
  const data = JSON.parse(tags.find((t) => t.attrs.type === 'application/ld+json').children)
  assert.equal(data.targetProduct.installUrl, 'https://chromewebstore.google.com/detail/clackety/higdnmjaknpgbkddkpfcigmnphhgoajc')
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

test('website serves the packaged extension and uses icons for theme, cycling and copying', () => {
  const plugin = assets()
  const html = plugin.transformIndexHtml(readFileSync('site/index.html', 'utf8'))
  assert.doesNotMatch(html, /<!-- icon:/)
  assert.equal(html.match(/<svg /g).length, 10)
  assert.match(html, /id="speaker"[^>]*aria-controls="volume-panel"/)
  assert.match(html, /type="range" id="volume"[^>]*max="200" value="55"/)
  const panel = html.match(/<div class="mix" id="volume-panel"[^>]*inert>([\s\S]*?)<\/div>/)[1]
  assert.match(panel, /for="volume">Volume/)
  assert.match(panel, /for="stereo">Stereo <input type="checkbox" id="stereo" checked/)
  assert.ok(html.indexOf('id="speaker"') < html.indexOf('id="preview"'))
  assert.match(html, /id="theme"[^>]*role="switch"/)
  assert.match(html, /id="prev"[^>]*>\s*<svg/)
  assert.match(html, /id="next"[^>]*>\s*<svg/)
  assert.equal(html.match(/class="copy"[^>]*>\s*<svg/g).length, 2)
  assert.doesNotMatch(html, /<a [^>]*>\s*<svg/)
  const files = new Map()
  plugin.generateBundle.call({ emitFile: ({ fileName, source }) => files.set(fileName, source) })
  assert.ok(files.get('clackety-chrome.zip').equals(readFileSync('extension/store/upload/clackety.zip')))
  assert.deepEqual(files.get('mark.svg'), readFileSync('assets/mark.svg'))
  const touch = files.get('apple-touch-icon.png')
  assert.equal(touch.readUInt32BE(16), 180)
  assert.equal(touch.readUInt32BE(20), 180)
})

test('the public store link and installation check use the same listing', () => {
  const source = readFileSync('site/index.html', 'utf8')
  const id = 'abcdefghijklmnop'.repeat(2)
  assert.throws(() => assets('invalid'))
  const html = assets().transformIndexHtml(source)
  assert.ok(html.includes('https://chromewebstore.google.com/detail/clackety/higdnmjaknpgbkddkpfcigmnphhgoajc'))
  assert.ok(html.includes('data-store-id="higdnmjaknpgbkddkpfcigmnphhgoajc"'))
  assert.doesNotMatch(html, /Load unpacked|Get the preview|Developer mode/)
  assert.ok(assets(id).transformIndexHtml(source).includes('data-store-id="' + id + '"'))
  assert.match(html, /Add to Chrome/)
  assert.doesNotMatch(html, /href="\/clackety-chrome.zip"/)
})

test('old site and www redirect to the canonical HTTPS domain with path and query intact', async () => {
  for (const host of ['www.clackety.dev', 'clackety.hunvreus.workers.dev']) {
    for (const path of ['/', '/privacy?source=store']) {
      const response = await worker.fetch(new Request('https://' + host + path), {})
      assert.equal(response.status, 308)
      assert.equal(response.headers.get('location'), 'https://clackety.dev' + path)
    }
  }
  const request = new Request('https://clackety.dev/privacy')
  const asset = new Response('Privacy')
  assert.equal(await worker.fetch(request, { ASSETS: { fetch: () => asset } }), asset)
})
