import { build } from 'vite'
import { readFileSync } from 'node:fs'
import { resolve, basename } from 'node:path'
import { inlineIcons } from './icons.js'
import { defaults, returnNames } from '../extension/src/rules.js'

export async function buildOptions(files, switches, mice) {
  const root = resolve('extension/options')
  const selected = 'value="' + defaults.voice + '"'
  switches = switches.replace(selected, selected + ' selected')
  const editor = readFileSync(resolve(root, 'editor.html'), 'utf8')
  const accents = Object.entries(returnNames).map(([id, name]) => '<option value="' + id + '">' + name + '</option>').join('')

  const result = await build({
    root, configFile: false, logLevel: 'error',
    plugins: [{
      name: 'extension-options', enforce: 'pre',
      resolveId(id) {
        if (id.endsWith('/dist/index.js')) return { id: '/engine/index.js', external: 'absolute' }
        // Keep the popup's lazily loaded preview and the extension API modules shared.
        if (id.startsWith('../src/')) return { id: '/' + basename(id), external: 'absolute' }
      },
      transformIndexHtml: { order: 'pre', handler(html) {
        return inlineIcons(html.replace('<!-- editor -->', editor)
          .replace('<!-- switches -->', switches)
          .replace('<!-- accents -->', accents)
          .replace('<!-- mice -->', mice))
      } },
    }],
    build: {
      write: false, modulePreload: false,
      rollupOptions: { input: resolve(root, 'options.html') },
    },
  })
  for (const item of result.output) {
    files[item.fileName] = Buffer.from(item.type === 'chunk' ? item.code : item.source)
  }
  // Existing editor bookmarks now open the same sheet as Customize keys.
  files['editor.html'] = Buffer.from('<!doctype html><meta http-equiv="refresh" content="0;url=options.html#/keyboard/edit">')
  files['FFLATE-LICENSE.txt'] = readFileSync('node_modules/fflate/LICENSE')
}
