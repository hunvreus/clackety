import { label } from '../scripts/switch-label.js'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { storeUrl } from './assets.js'
import { switches } from '../dist/index.js'

const defaultSwitch = 'cherry-mx-black-abs'
const site = 'https://clackety.dev/'
const repo = 'https://github.com/hunvreus/clackety'
const npm = 'https://www.npmjs.com/package/clackety'
const title = 'Clackety | Mechanical keyboard sounds for Chrome and the web'
const description = `Try ${switches.length} mechanical keyboard sounds. Pick sites in Chrome or add typing sounds to your app with the Clackety JavaScript library.`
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
  targetProduct: {
    '@type': 'SoftwareApplication',
    name: 'Clackety for Chrome',
    installUrl: storeUrl(),
    applicationCategory: 'BrowserApplication',
    operatingSystem: 'Desktop Chrome',
  },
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
    generateBundle() {
      const emit = (fileName, source) => this.emitFile({ type: 'asset', fileName, source })
      const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
      const docs = readme.slice(readme.indexOf('## Quick start'), readme.indexOf('## Development'))
      emit(
        'clackety.md',
        `# Clackety\n\n${description}\n\n[Interactive keyboard](${site}) · [npm](${npm}) · [Source](${repo})\n\n${docs}[Sound licenses](${repo}/blob/main/NOTICE.md)\n`,
      )
      emit(
        'llms.txt',
        `# Clackety

> ${description}

The Chrome extension plays sounds on all sites or selected sites. Volume and stereo settings apply to previews and typing. The library adds keyboard sounds inside a web page. It requires Web Audio and a user gesture. It does not listen to typing in other apps.

## Resources

- [Chrome extension privacy policy](${site}privacy)
- [Add to Chrome](${storeUrl()})
- [Interactive demo](${site})
- [Installation, API, switch names and custom samples](${site}clackety.md)
- [npm package](${npm})
- [Source code](${repo})
- [Sound licenses](${repo}/blob/main/NOTICE.md)
`,
      )
      emit(
        'robots.txt',
        `# Markdown: ${site}clackety.md\n# Guide: ${site}llms.txt\nUser-agent: *\nAllow: /\n\nSitemap: ${site}sitemap.xml\n`,
      )
      emit(
        'sitemap.xml',
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${site}</loc></url></urlset>\n`,
      )
    },
  }
}
