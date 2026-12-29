import { label } from '../scripts/switch-label.js'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { marked } from 'marked'
import { pagePath } from './markdown.js'
import { macUrl, storeUrl } from './assets.js'
import { switches } from '../dist/index.js'

const defaultSwitch = 'novelkeys-cream'
const site = 'https://clackety.dev/'
const repo = 'https://github.com/hunvreus/clackety'
const npm = 'https://www.npmjs.com/package/clackety'
const skillPath = '.well-known/agent-skills/clackety/SKILL.md'
const skillIndex = '.well-known/agent-skills/index.json'
const title = 'Clackety | Mechanical keyboard sounds for Chrome, Mac and the web'
const description = 'Try mechanical keyboard sounds in your browser. Download Clackety for Mac, add it to Chrome, or bring the same sounds to your site with JavaScript.'
const card = readFileSync(new URL('./public/social-card.jpg', import.meta.url))
const image = site + 'social-card.jpg?v=' + createHash('sha256').update(card).digest('hex').slice(0, 12)
const alt = 'Clackety above eight cream keys spelling CLACKETY and an orange speaker key.'
const meta = {
  description,
  author: 'Ronan Berder',
  robots: 'index, follow, max-image-preview:large',
  'og:type': 'website',
  'og:site_name': 'Clackety',
  'og:locale': 'en_US',
  'og:url': site,
  'og:title': title,
  'og:description': description,
  'og:image': image,
  'og:image:type': 'image/jpeg',
  'og:image:width': '1200',
  'og:image:height': '630',
  'og:image:alt': alt,
  'twitter:card': 'summary_large_image',
  'twitter:title': title,
  'twitter:description': description,
  'twitter:image': image,
  'twitter:image:alt': alt,
}
const schema = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareSourceCode',
  name: 'Clackety',
  description,
  url: site,
  image,
  author: { '@type': 'Person', name: 'Ronan Berder', url: 'https://github.com/hunvreus' },
  codeRepository: repo,
  sameAs: npm,
  targetProduct: [
    {
      '@type': 'SoftwareApplication',
      name: 'Clackety for Mac',
      downloadUrl: macUrl,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'macOS 15 or later',
    },
    {
      '@type': 'SoftwareApplication',
      name: 'Clackety for Chrome',
      installUrl: storeUrl(),
      applicationCategory: 'BrowserApplication',
      operatingSystem: 'Desktop Chrome',
    },
  ],
  programmingLanguage: ['JavaScript', 'TypeScript'],
  runtimePlatform: 'Web browser',
}

export default function metadata() {
  return {
    name: 'clackety-metadata',
    transformIndexHtml(html) {
      if (!switches.includes(defaultSwitch))
        throw new Error('Missing demo switch: ' + defaultSwitch)
      const options = switches
        .map(
          (id) =>
            `<option value="${id}"${id === defaultSwitch ? ' selected' : ''}>${label(id)}</option>`,
        )
        .join('')
      return {
        html: html
          .replace('<!-- title -->', title)
          .replaceAll('<!-- count -->', String(switches.length))
          .replace('<!-- default-switch -->', defaultSwitch)
          .replace('<!-- switches -->', options),
        tags: [
          { tag: 'link', attrs: { rel: 'canonical', href: site } },
          { tag: 'link', attrs: { rel: 'describedby', type: 'text/plain', href: site + 'llms.txt' } },
          {
            tag: 'link',
            attrs: { rel: 'alternate', type: 'text/markdown', href: site + 'clackety.md' },
          },
          ...Object.entries(meta).map(([key, content]) => ({
            tag: 'meta',
            attrs: { [key.startsWith('og:') ? 'property' : 'name']: key, content },
          })),
          {
            tag: 'script',
            attrs: { type: 'application/ld+json' },
            children: JSON.stringify(schema),
          },
        ].map((tag) => ({ ...tag, injectTo: 'head' })),
      }
    },
    configureServer(server) {
      const files = documents()
      server.middlewares.use((request, response, next) => {
        if (!['GET', 'HEAD'].includes(request.method)) return next()
        const path = request.url.split('?')[0]
        const page = pagePath(path, request.headers.accept)
        if (page) response.setHeader('Vary', 'Accept')
        const name = (page || path).slice(1) + (page === '/privacy' || page === '/support' ? '.html' : '')
        if (!files.has(name)) return next()
        const type = { html: 'text/html', md: 'text/markdown', json: 'application/json', xml: 'application/xml' }[name.split('.').pop()]
        response.setHeader('Content-Type', (type || 'text/plain') + '; charset=utf-8')
        response.end(files.get(name))
      })
    },
    generateBundle() {
      for (const [fileName, source] of documents()) this.emitFile({ type: 'asset', fileName, source })
    },
  }
}

function documents() {
  const files = new Map()
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
  const docs = readme.slice(readme.indexOf('## Quick start'), readme.indexOf('## Development'))
    .replaceAll('(desktop/README.md)', '(' + repo + '/blob/main/desktop/README.md)')
  const guide = `# Clackety\n\n${description}\n\n[Interactive keyboard](${site}) · [Clackety for Mac](${site}#mac) · [Clackety for Chrome](${storeUrl()}) · [Clackety for JavaScript](${npm}) · [Source](${repo})\n\n${docs}[Sound licenses](${repo}/blob/main/NOTICE.md)\n`
  files.set('clackety.md', guide)
  files.set('llms-full.txt', guide)
  const template = readFileSync(new URL('./document.html', import.meta.url), 'utf8')
  for (const [path, title, summary] of [
    ['privacy', 'Privacy policy', 'How Clackety for Mac and Chrome uses input events and keeps your settings and recordings on your device.'],
    ['support', 'Support', 'Set up typing sounds, fix playback issues, move a keyboard or contact Clackety support.'],
  ]) {
    const source = readFileSync(new URL('../' + path.toUpperCase() + '.md', import.meta.url), 'utf8')
    // Only render the two repository documents. Keep anchors used by installed apps stable.
    const body = marked.parse(source)
      .replace('<h2>Clackety for Mac', '<h2 id="mac">Clackety for Mac')
      .replace('<h2>Clackety for Chrome', '<h2 id="chrome">Clackety for Chrome')
      .replace('<h3>Remove local data', '<h3 id="data">Remove local data')
    files.set(path + '.md', source)
    files.set(path + '.html', template.replaceAll('__PATH__', path).replace('__TITLE__', title)
      .replace('__DESCRIPTION__', summary).replace('<!-- content -->', () => body))
  }

  const skill = readFileSync(new URL('../skills/clackety/SKILL.md', import.meta.url), 'utf8')
  const frontmatter = skill.match(/^---\r?\nname: clackety\r?\ndescription: (.+)\r?\n---\r?\n/)
  if (!frontmatter) throw new Error('Invalid Clackety skill metadata')
  files.set(skillPath, skill)
  files.set(skillIndex, JSON.stringify({
    $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
    skills: [{
      name: 'clackety',
      type: 'skill-md',
      description: frontmatter[1],
      url: site + skillPath,
      digest: 'sha256:' + createHash('sha256').update(skill).digest('hex'),
    }],
  }, null, 2) + '\n')
  files.set(
    'llms.txt',
    `# Clackety

> ${description}

Clackety for Mac plays keyboard and mouse sounds across apps from the macOS menu bar. Clackety for Chrome plays keyboard and optional mouse sounds on all sites or selected sites. Volume and stereo settings apply to previews and typing. Clackety for JavaScript adds keyboard sounds to a web page. It requires Web Audio and a user gesture. It does not listen to typing in other apps.

## Resources

- [Mac and Chrome privacy policy](${site}privacy)
- [Help and contact](${site}support)
- [Clackety for Chrome](${storeUrl()})
- [Clackety for Mac](${site}#mac)
- [Clackety for JavaScript](${npm})
- [Interactive demo](${site})
- [Installation, API, switch names and custom samples](${site}clackety.md)
- [Full documentation in one file](${site}llms-full.txt)
- [JavaScript integration skill](${site}${skillPath})
- [Agent skills index](${site}${skillIndex})
- [npm package](${npm})
- [Source code](${repo})
- [Sound licenses](${repo}/blob/main/NOTICE.md)
`,
  )
  files.set(
    'robots.txt',
    `User-agent: *\nAllow: /\n\nSitemap: ${site}sitemap.xml\n\n# Markdown: ${site}clackety.md\n# Guide: ${site}llms.txt\n# Full documentation: ${site}llms-full.txt\n# Agent skills: ${site}${skillIndex}\n`,
  )
  files.set(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${site}</loc></url>\n  <url><loc>${site}privacy</loc></url>\n  <url><loc>${site}support</loc></url>\n</urlset>\n`,
  )
  return files
}
