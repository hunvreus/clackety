import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { unzipSync, zipSync } from 'fflate'

const files = unzipSync(readFileSync('extension/clackety.zip'))
const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']))
manifest.externally_connectable.matches = ['https://clackety.dev/*']
files['manifest.json'] = Buffer.from(JSON.stringify(manifest, null, 2) + '\n')

const out = 'extension/store/upload'
mkdirSync(out, { recursive: true })
// Identical upload contents should produce identical checksums on a rebuild.
writeFileSync(out + '/clackety.zip', zipSync(files, { level: 6, mtime: new Date(1980, 0, 1) }))
writeFileSync(out + '/icon-128.png', files[manifest.icons[128]])
console.log('Clackety ' + manifest.version + ' ready in ' + out)
