import { build } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'node:fs'
import { resolve, basename } from 'node:path'
import { inlineIcons } from './icons.js'
import { defaults } from '../extension/src/rules.js'
import { mousePacks } from '../assets/mouse-packs.js'

// The site and editor share a playable keyboard. Only extension pages get
// access to editing, pack import and Chrome's settings.
export async function buildOptions(files, switches) {
  const root = resolve('extension/options')
  const demo = readFileSync('site/index.html', 'utf8')
  const keyboard = demo.match(/<!-- keyboard-start -->([\s\S]*?)<!-- keyboard-end -->/)[1]
  const selected = 'value="' + defaults.voice + '"'
  switches = switches.replace(selected, selected + ' selected')
  const navigation = readFileSync(resolve(root, 'navigation.html'), 'utf8')
  const mice = mousePacks.map(({ id, name }) => '<option value="' + id + '">' + name + '</option>').join('')
  files['theme.js'] = Buffer.from(demo.match(/<script>([\s\S]*?)<\/script>/)[1])

  const result = await build({
    root, configFile: false, logLevel: 'error',
    plugins: [tailwindcss(), {
      name: 'extension-options', enforce: 'pre',
      resolveId(id) {
        if (id.endsWith('/dist/index.js')) return { id: '/engine/index.js', external: 'absolute' }
        // Keep the popup's lazily loaded preview and the extension API modules shared.
        if (id.startsWith('../src/')) return { id: '/' + basename(id), external: 'absolute' }
      },
      transformIndexHtml: { order: 'pre', handler(html, { filename }) {
        const link = 'href="' + basename(filename) + '"'
        const mast = navigation.replace(link, link + ' aria-current="page"')
        return inlineIcons(html.replace('<!-- navigation -->', mast)
          .replace('<!-- keyboard -->', keyboard.trim())
          .replace('<!-- switches -->', switches)
          .replace('<!-- mice -->', mice))
      } },
    }],
    build: {
      write: false, modulePreload: false,
      rollupOptions: { input: [resolve(root, 'options.html'), resolve(root, 'editor.html')] },
    },
  })
  for (const item of result.output) {
    files[item.fileName] = Buffer.from(item.type === 'chunk' ? item.code : item.source)
  }
  files['fonts/plex-mono.woff2'] = readFileSync('site/public/fonts/plex-mono.woff2')
  for (const license of ['plex', 'source-sans', 'eb-garamond'])
    files['fonts/' + license + '-license.txt'] = readFileSync('site/public/fonts/' + license + '-license.txt')
  files['FFLATE-LICENSE.txt'] = readFileSync('node_modules/fflate/LICENSE')
}
