import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'

import { Resvg } from '@resvg/resvg-js'
import { inlineIcons } from '../scripts/icons.js'

const files = {
  'lucide-license.txt': ['../node_modules/lucide/LICENSE', 'text/plain'],
  'clackety-chrome.zip': ['../extension/clackety.zip', 'application/zip'],
  'apple-touch-icon.png': ['../assets/mark.svg', 'image/png'],
  'mark.svg': ['../assets/mark.svg', 'image/svg+xml'],
  'fonts/instrument-serif-license.txt': [
    '../node_modules/@fontsource/instrument-serif/LICENSE',
    'text/plain',
  ],
}

function asset(fileName) {
  const source = readFileSync(new URL(files[fileName][0], import.meta.url))
  if (fileName !== 'apple-touch-icon.png') return source
  return new Resvg(source, {
    fitTo: { mode: 'width', value: 180 },
    background: '#c53d08',
  }).render().asPng()
}

// Unpacked Chrome IDs derive from the absolute path. Only expose this in local previews.
function localId(server) {
  const path = fileURLToPath(new URL('../extension/dist', import.meta.url))
  const id = createHash('sha256')
    .update(path)
    .digest('hex')
    .slice(0, 32)
    .replace(/./g, (d) => String.fromCharCode(97 + parseInt(d, 16)))
  server.middlewares.use('/__clackety-local-id', (_req, res) => {
    res.end(id)
  })
}

export default function assets(storeId = process.env.CLACKETY_STORE_ID) {
  if (storeId && !/^[a-p]{32}$/.test(storeId)) throw Error('Invalid CLACKETY_STORE_ID')
  return {
    name: 'clackety-assets',
    transformIndexHtml(html) {
      if (storeId) {
        html = html
          .replace(
            /<a class="btn download" id="get-extension"[^>]*>[\s\S]*?<\/a>/,
            `<a class="btn download" id="get-extension" data-store-id="${storeId}" href="https://chromewebstore.google.com/detail/${storeId}" target="_blank" rel="noopener">Add to Chrome</a>`,
          )
          .replace('<div id="preview-help">', '<div id="preview-help" hidden>')
          .replace('<div id="extension-help" hidden>', '<div id="extension-help">')
      }
      return inlineIcons(html)
    },
    configurePreviewServer: localId,
    configureServer(server) {
      localId(server)
      for (const [fileName, [, type]] of Object.entries(files)) {
        server.middlewares.use('/' + fileName, (_req, res) => {
          res.setHeader('Content-Type', type)
          res.end(asset(fileName))
        })
      }
    },
    generateBundle() {
      // Only local development needs loopback installation checks.
      for (const fileName of Object.keys(files)) {
        this.emitFile({
          type: 'asset',
          fileName,
          source: fileName === 'clackety-chrome.zip'
            ? readFileSync(new URL('../extension/store/upload/clackety.zip', import.meta.url))
            : asset(fileName),
        })
      }
    },
  }
}
