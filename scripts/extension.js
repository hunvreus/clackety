import { binaryCatalog } from './audio-assets.js'
import { fileURLToPath } from 'node:url'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
import { zipSync } from 'fflate'
import { mousePacks } from '../assets/mouse-packs.js'
import { switches } from '../dist/index.js'
import { label } from './switch-label.js'
import { buildOptions } from './options.js'
import { dirname } from 'node:path'
import { inlineIcons } from './icons.js'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))

const files = { 'sample.js': readFileSync('assets/sample.js') }
for (const file of readdirSync('extension/src')) {
  if (/\.(js|css|html|json)$/.test(file)) files[file] = readFileSync('extension/src/' + file)
}
files['worker.js'] = Buffer.from(files['worker.js'].toString().replace('[/* keyboards */]', JSON.stringify(switches)))
files['popup.css'] = Buffer.concat([readFileSync('extension/controls.css'), files['popup.css']])
const options = switches.map((id) => `<option value="${id}">${label(id)}</option>`).join('')
const mice = mousePacks.map(({ id, name }) => '<option value="' + id + '">' + name + '</option>').join('')
files['popup.html'] = Buffer.from(
  inlineIcons(files['popup.html'].toString()).replace('<!-- switches -->', options).replace('<!-- mice -->', mice),
)
for (const name of ['index', 'audio']) {
  files['engine/' + name + '.js'] = readFileSync('dist/' + name + '.js')
}
files['engine/catalog.js'] = Buffer.from(await binaryCatalog((file, bytes) => {
  files['engine/generated/' + file] = bytes
  return `new URL('./generated/${file}', import.meta.url).href`
}))
await buildOptions(files, options, mice)
const mark = readFileSync('assets/mark.svg', 'utf8')
// Desaturate the same artwork at build time. Keep the Return legend white.
const inactive = mark.replace(/#[0-9a-f]{6}/gi, (hex) => {
  const [r, g, b] = hex.slice(1).match(/../g).map((pair) => parseInt(pair, 16))
  const gray = Math.round(0.299 * r + 0.587 * g + 0.114 * b)
  return '#' + gray.toString(16).padStart(2, '0').repeat(3)
})
const manifest = JSON.parse(files['manifest.json'])
for (const [art, sizes] of [[mark, manifest.icons], [inactive, manifest.action.default_icon]]) {
  for (const [size, file] of Object.entries(sizes)) {
    // The store expects a 96px square design on a 128px transparent canvas.
    const source = size === '128' ? art.replace('0 0 48 48', '-6.666667 -6.666667 61.333334 61.333334') : art
    const icon = new Resvg(source, { fitTo: { mode: 'width', value: Number(size) } })
    files[file] = icon.render().asPng()
  }
}
files['instrument.woff2'] = readFileSync(
  'node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2',
)
files['FONT-LICENSE.txt'] = readFileSync('node_modules/@fontsource/instrument-serif/LICENSE')
files['ICON-LICENSE.txt'] = readFileSync('node_modules/lucide/LICENSE')
for (const name of ['NOTICE.md', 'LICENSE']) files[name] = readFileSync(name)

rmSync('extension/dist', { recursive: true, force: true })
mkdirSync('extension/dist/engine/generated', { recursive: true })
for (const [name, data] of Object.entries(files)) {
  mkdirSync(dirname('extension/dist/' + name), { recursive: true })
  writeFileSync('extension/dist/' + name, data)
}
// Give both archives the same stable file order, independent of filesystem order.
const sorted = Object.fromEntries(Object.keys(files).sort().map(name => [name, files[name]]))
writeFileSync('extension/clackety.zip', zipSync(sorted, { level: 6, mtime: new Date(1980, 0, 1) }))
