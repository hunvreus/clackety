import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { switches } from 'clackety'
import assets, { macUrl } from '../site/assets.js'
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
  assert.equal(data.targetProduct[0].downloadUrl, macUrl)
  assert.equal(data.targetProduct[1].installUrl, 'https://chromewebstore.google.com/detail/clackety/higdnmjaknpgbkddkpfcigmnphhgoajc')
  assert.equal(data.name, 'Clackety')
  assert.equal(data.url, tags.find((t) => t.attrs.rel === 'canonical').attrs.href)
  assert.equal(data.image, meta['og:image'])
  const files = new Map()
  plugin.generateBundle.call({ emitFile: ({ fileName, source }) => files.set(fileName, source) })
  assert.match(files.get('clackety.md'), /npm install clackety/)
  for (const file of ['clackety.md', 'llms.txt']) {
    assert.doesNotMatch(files.get(file), /#customize|Use in Chrome|web editor|coming soon|upcoming/i)
    for (const platform of ['Mac', 'Chrome', 'JavaScript'])
      assert.ok(files.get(file).includes('Clackety for ' + platform))
    assert.match(files.get(file), /clackety\.dev\/#mac/)
  }
  for (const id of switches) assert.ok(files.get('clackety.md').includes('`' + id + '`'))
})

test('the guide, agent skill and public pages are discoverable from the release site', () => {
  const plugin = metadata()
  const files = new Map()
  plugin.generateBundle.call({ emitFile: ({ fileName, source }) => files.set(fileName, source) })
  const { tags } = plugin.transformIndexHtml('')
  const origin = 'https://clackety.dev/'
  assert.equal(tags.find(t => t.attrs.rel === 'describedby').attrs.href, origin + 'llms.txt')
  assert.equal(files.get('llms-full.txt'), files.get('clackety.md'))
  assert.equal(files.get('privacy.md'), readFileSync('PRIVACY.md', 'utf8'))
  const index = '.well-known/agent-skills/index.json'
  const { skills: [skill] } = JSON.parse(files.get(index))
  assert.equal(skill.url, origin + '.well-known/agent-skills/clackety/SKILL.md')
  const content = files.get(new URL(skill.url).pathname.slice(1))
  assert.equal(content, readFileSync('skills/clackety/SKILL.md', 'utf8'))
  assert.ok(content.startsWith(`---\nname: ${skill.name}\ndescription: ${skill.description}\n`))
  assert.equal(skill.digest, 'sha256:' + createHash('sha256').update(content).digest('hex'))
  for (const path of [index, 'llms-full.txt']) {
    assert.ok(files.get('robots.txt').includes(origin + path))
    assert.ok(files.get('llms.txt').includes(origin + path))
  }
  for (const path of ['', 'privacy', 'support']) assert.ok(files.get('sitemap.xml').includes(`<loc>${origin}${path}</loc>`))
  const security = readFileSync('site/public/.well-known/security.txt', 'utf8')
  assert.match(security, /^Contact: (mailto:|https:\/\/)\S+$/m)
  assert.ok(security.includes('Canonical: ' + origin + '.well-known/security.txt'))
  assert.ok(Date.parse(security.match(/^Expires: (.+)$/m)[1]) > Date.now(), 'Review and renew security.txt')
})

test('the dev server exposes the same guide, skill and privacy links as the built site', () => {
  let handle
  metadata().configureServer({ middlewares: { use(fn) { handle = fn } } })
  function serve(url, accept = '*/*') {
    const request = { method: 'GET', url, headers: { accept } }
    const response = { setHeader(name, value) { this[name] = value }, end(body) { this.body = body } }
    handle(request, response, () => { response.fallback = request.url })
    return response
  }
  assert.match(serve('/privacy?source=store').body, /Clackety for Mac/)
  assert.match(serve('/support')['Content-Type'], /^text\/html/)
  assert.equal(serve('/support', 'text/markdown').body, serve('/support.md').body)
  assert.equal(serve('/privacy', 'text/markdown').body, serve('/privacy.md').body)
  assert.equal(serve('/').fallback, '/')
  assert.equal(serve('/', 'text/markdown').body, serve('/llms-full.txt').body)
  const index = JSON.parse(serve('/.well-known/agent-skills/index.json').body)
  assert.match(serve(new URL(index.skills[0].url).pathname)['Content-Type'], /^text\/markdown/)
  assert.match(serve('/llms.txt')['Content-Type'], /^text\/plain/)
})

test('Mac settings and store metadata link to complete, consistent help pages', () => {
  const files = new Map()
  metadata().generateBundle.call({ emitFile: ({ fileName, source }) => files.set(fileName, source) })
  const prefs = readFileSync('desktop/App/PreferencesView.swift', 'utf8')
  for (const name of ['privacy', 'support']) {
    const html = files.get(name + '.html')
    assert.match(html, /<h2 id="mac">Clackety for Mac/)
    assert.match(html, /<h2 id="chrome">Clackety for Chrome/)
    assert.match(html, /mailto:/)
    assert.doesNotMatch(html, /__\w+__|<script|<iframe/)
    assert.ok(html.includes('href="https://clackety.dev/' + name + '.md"'))
    assert.ok(prefs.includes('https://clackety.dev/' + name))
    assert.ok(files.get('llms.txt').includes('https://clackety.dev/' + name))
    assert.equal(files.get(name + '.md'), readFileSync(name.toUpperCase() + '.md', 'utf8'))
  }
  assert.match(files.get('support.html'), /id="data"/)
  assert.match(files.get('privacy.html'), /Input Monitoring/)
})

test('the homepage, support and privacy policy serve Markdown only when explicitly preferred', async () => {
  const ASSETS = { fetch: (request) => new Response(new URL(request.url).pathname) }
  for (const [url, accept, path] of [
    ['/', '*/*', '/'],
    ['/', 'text/html,text/markdown;q=0.5', '/'],
    ['/', 'text/markdown;q=0', '/'],
    ['/', 'text/markdown', '/clackety.md'],
    ['/privacy', 'text/html', '/privacy'],
    ['/privacy', 'text/markdown', '/privacy.md'],
    ['/support', 'text/markdown', '/support.md'],
    ['/support', 'text/html', '/support'],
  ]) {
    const response = await worker.fetch(
      new Request('https://example.org' + url, { headers: { accept } }),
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
  for (const id of ['prev', 'next', 'speaker', 'theme'])
    assert.match(html, new RegExp('id="' + id + '"[^>]*>\\s*<svg'))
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
  assert.equal(html.match(/<a class="btn download"[^>]*>\s*<svg/g).length, 2)
  const files = new Map()
  plugin.generateBundle.call({ emitFile: ({ fileName, source }) => files.set(fileName, source) })
  assert.ok(![...files.keys()].some(name => /Clackety(-local)?\.zip/i.test(name)))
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
  assert.doesNotMatch(html, /customize|transfer|editor\.html|edit-panel|import-layout|export-layout|layout-tip/i)
  assert.doesNotMatch(html, /soon|upcoming|__MAC_URL__|Clackety-local/i)
  const apps = html.match(/<nav class="apps"[^>]*>([\s\S]*?)<\/nav>/)[1]
  const header = html.match(/<header>([\s\S]*?)<\/header>/)[1]
  assert.doesNotMatch(header, /href="#install"|JavaScript library/i)
  assert.doesNotMatch(apps, /Across apps on macOS|On the sites you choose/i)
  assert.ok(header.includes('class="seal" href="' + macUrl + '"'))
  assert.match(header, /<span>New!<\/span>For Mac<strong>Free<\/strong>/)
  assert.ok(apps.includes('href="' + macUrl + '"'))
  assert.match(macUrl, /^https:\/\/github\.com\/hunvreus\/clackety\/releases\/download\/mac-v\d+\.\d+\.\d+\/Clackety\.zip$/)
  assert.match(apps, /id="mac">\s*<a [^>]*data-variant="accent"[^>]*>[\s\S]*?Download for Mac/)
  assert.match(apps, /id="chrome">\s*<a [^>]*data-variant="outline"[^>]*>[\s\S]*?Add to Chrome/)
  assert.ok(html.indexOf(apps) < html.indexOf('id="install"'))
  assert.doesNotMatch(readFileSync('site/main.js', 'utf8'), /createEditor|indexedDB|chrome\.storage|import-pack/)
  assert.match(html, /Add to Chrome/)
  assert.doesNotMatch(html, /href="\/clackety-chrome.zip"/)
})

test('installation detection ignores stale replies and never transfers a keyboard', async t => {
  const id = 'abcdefghijklmnop'.repeat(2)
  const elements = {
    'get-extension': { dataset: { storeId: id } }, installed: {},
  }
  const first = Promise.withResolvers()
  let focus, reply = first.promise
  const messages = []
  globalThis.chrome = { runtime: { sendMessage(target, message) {
    assert.equal(target, id)
    messages.push(message)
    return reply
  } } }
  globalThis.window = { chrome, addEventListener(type, listener) { if (type === 'focus') focus = listener } }
  globalThis.location = { origin: 'https://clackety.dev' }
  globalThis.document = { getElementById: key => elements[key] }
  t.after(() => {
    for (const name of ['chrome', 'window', 'location', 'document']) delete globalThis[name]
  })
  const { detectInstallation } = await import('../site/extension.js')
  detectInstallation()
  reply = { installed: true, editor: true }
  await focus()
  first.resolve({ installed: false })
  await first.promise
  assert.ok(messages.every(message => message.type === 'clackety:installed'))
  assert.equal(elements.installed.hidden, false)
  assert.equal(elements['get-extension'].hidden, true)
  reply = { installed: false }
  await focus()
  assert.equal(elements.installed.hidden, true)
  assert.equal(elements['get-extension'].hidden, false)
  reply = { installed: true }
  await focus()
  assert.equal(elements.installed.hidden, false)
  assert.equal(elements['get-extension'].hidden, true)
})

test('old site and www redirect to the canonical HTTPS domain with path and query intact', async () => {
  for (const host of ['www.clackety.dev', 'clackety.hunvreus.workers.dev']) {
    for (const path of ['/', '/privacy?source=store']) {
      const response = await worker.fetch(new Request('https://' + host + path), {})
      assert.equal(response.status, 308)
      assert.equal(response.headers.get('location'), 'https://clackety.dev' + path)
    }
  }
  const request = new Request('https://clackety.dev/.well-known/agent-skills/index.json')
  const asset = new Response('Privacy')
  assert.equal(await worker.fetch(request, { ASSETS: { fetch: () => asset } }), asset)
})
