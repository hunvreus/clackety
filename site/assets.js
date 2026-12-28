import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createReadStream, existsSync, readFileSync } from 'node:fs'

import { Resvg } from '@resvg/resvg-js'
import { inlineIcons } from '../scripts/icons.js'

const files = {
  'lucide-license.txt': ['../node_modules/lucide/LICENSE', 'text/plain'],
  'clackety-chrome.zip': ['../extension/clackety.zip', 'application/zip'],
  'apple-touch-icon.png': ['../assets/mark.svg', 'image/png'],
  'mark.svg': ['../assets/mark.svg', 'image/svg+xml'],
  'fonts/instrument-serif.woff2': ['../node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2', 'font/woff2'],
  'fonts/source-sans.woff2': ['../node_modules/@fontsource-variable/source-sans-3/files/source-sans-3-latin-wght-normal.woff2', 'font/woff2'],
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

// Public builds link only to the notarized release. The development archive stays local.
const localMac = new URL('../desktop/dist/Clackety-local.zip', import.meta.url)
const version = readFileSync(new URL('../desktop/Info.plist', import.meta.url), 'utf8')
  .match(/<key>CFBundleShortVersionString<\/key>\s*<string>([\d.]+)<\/string>/)[1]
export const macUrl = `https://github.com/hunvreus/clackety/releases/download/mac-v${version}/Clackety.zip`

export const listingId = process.env.CLACKETY_STORE_ID || 'higdnmjaknpgbkddkpfcigmnphhgoajc'

export function storeUrl(id = listingId) {
  if (!/^[a-p]{32}$/.test(id)) throw Error('Invalid CLACKETY_STORE_ID')
  return `https://chromewebstore.google.com/detail/clackety/${id}`
}

export default function assets(storeId = listingId) {
  const url = storeUrl(storeId)
  return {
    name: 'clackety-assets',
    transformIndexHtml(html, context) {
      const mac = context?.server && existsSync(localMac) ? '/Clackety.zip' : macUrl
      return inlineIcons(html.replaceAll('__MAC_URL__', mac)
        .replace('__STORE_URL__', url).replace('__STORE_ID__', storeId))
    },
    configurePreviewServer: localId,
    configureServer(server) {
      localId(server)
      server.middlewares.use('/Clackety.zip', (_req, res, next) => {
        if (!existsSync(localMac)) return next()
        res.setHeader('Content-Type', 'application/zip')
        res.setHeader('Content-Disposition', 'attachment; filename="Clackety.zip"')
        createReadStream(localMac).on('error', next).pipe(res)
      })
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
