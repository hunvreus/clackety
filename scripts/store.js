import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { unzipSync, zipSync } from 'fflate'

const files = unzipSync(readFileSync('extension/clackety.zip'))
const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']))
manifest.externally_connectable.matches = ['https://clackety.hunvreus.workers.dev/*']
files['manifest.json'] = Buffer.from(JSON.stringify(manifest, null, 2) + '\n')

const out = 'extension/store/upload'
mkdirSync(out, { recursive: true })
writeFileSync(out + '/clackety.zip', zipSync(files, { level: 6 }))
writeFileSync(out + '/icon-128.png', files[manifest.icons[128]])
console.log('Clackety ' + manifest.version + ' ready in ' + out)
