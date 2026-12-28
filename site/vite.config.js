import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { binaryCatalog } from '../scripts/audio-assets.js'
import assets from './assets.js'
import metadata from './metadata.js'

const catalog = fileURLToPath(new URL('../dist/catalog.js', import.meta.url))
const audio = {
  name: 'clackety-audio',
  apply: 'build',
  load(id) {
    if (id !== catalog) return
    return binaryCatalog((name, source) => {
      const ref = this.emitFile({ type: 'asset', name, source })
      return 'import.meta.ROLLUP_FILE_URL_' + ref
    })
  },
}
// Keep the local preview on an origin allowed by the unpacked extension.
const local = { host: '127.0.0.1', port: 5284, strictPort: true }
export default defineConfig({
  server: local, preview: local,
  plugins: [tailwindcss(), assets(), metadata(), audio],
})
