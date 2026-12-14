import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'

mkdirSync('src/generated', { recursive: true })
const loaders = []
const codes = { default: 'default', space: 'Space', enter: 'Enter', backspace: 'Backspace' }

for (const file of readdirSync('packs').filter(name => name.endsWith('.zip')).sort()) {
  const id = file.slice(0, -4)
  const files = unzipSync(readFileSync('packs/' + file))
  const { sounds, license, metadata } = JSON.parse(new TextDecoder().decode(files['config.json']))
  if (license.type !== 'MIT' || metadata.author !== 'tplai') {
    throw new Error('Review license and update NOTICE.md for ' + id)
  }

  function sample(path) {
    return 'data:audio/wav;base64,' + Buffer.from(files[path]).toString('base64')
  }

  const pack = {}
  for (const [key, code] of Object.entries(codes)) {
    const { down, up } = sounds[key]
    if (!down.length || !up.length) throw new Error('Missing samples in ' + id)
    pack[code] = { down: down.map(sample), up: up.map(sample) }
  }
  writeFileSync('src/generated/' + id + '.ts',
    "import type { SoundPack } from '../audio.js'\nconst pack: SoundPack = " +
    JSON.stringify(pack) + "\nexport default pack\n")
  loaders.push("  '" + id + "': () => import('./generated/" + id + ".js'),")
}
writeFileSync('src/catalog.ts', 'export const catalog = {\n' + loaders.join('\n') + '\n}\n')
