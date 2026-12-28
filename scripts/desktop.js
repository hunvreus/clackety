import { vorbisDecoder } from './vorbis.js'
import { zipSync, strToU8 } from 'fflate'
import { mousePacks } from '../assets/mouse-packs.js'
import { readPack } from '../assets/import-pack.js'
import { signDesktop } from './sign-desktop.js'
import assert from 'node:assert/strict'
import { execFileSync as run, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, copyFileSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
import { switches } from '../dist/index.js'
import { label } from './switch-label.js'

if (process.platform !== 'darwin') throw Error('Build Clackety.app on macOS.')
const testOnly = process.argv.includes('--test-only')
const release = process.argv.includes('--release')
const organizer = process.argv.includes('--archive')
if ([testOnly, release, organizer].filter(Boolean).length > 1) throw Error('Choose one of --test-only, --archive or --release.')
if (release && (!process.env.CLACKETY_SIGN_IDENTITY?.trim() || process.env.CLACKETY_SIGN_IDENTITY.trim() === '-'))
  throw Error('Set CLACKETY_SIGN_IDENTITY to a Developer ID Application identity for a release. Omit --release for local builds.')
const universal = testOnly || release || organizer
const destination = 'desktop/dist/Clackety.app'
mkdirSync('desktop/dist', { recursive: true })
const stage = mkdtempSync('desktop/dist/.build-')
process.on('exit', () => rmSync(stage, { recursive: true, force: true }))
const app = stage + '/Clackety.app'
const contents = app + '/Contents'
const assets = contents + '/Resources'
const exe = contents + '/MacOS/Clackety'
if (!universal && process.argv.includes('--swift') && existsSync(destination)) {
  cpSync(destination, app, { recursive: true })
} else {
  for (const dir of [assets, contents + '/MacOS']) mkdirSync(dir, { recursive: true })
  for (const name of ['LICENSE', 'NOTICE.md']) copyFileSync(name, assets + '/' + name)
  const icons = stage + '/Clackety.iconset'
  mkdirSync(icons, { recursive: true })
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const svg = new Resvg(readFileSync('assets/mark.svg'), { fitTo: { mode: 'width', value: size * scale } })
      writeFileSync(icons + '/icon_' + size + 'x' + size + (scale === 2 ? '@2x' : '') + '.png', svg.render().asPng())
    }
  }
  run('iconutil', ['-c', 'icns', icons, '-o', assets + '/Clackety.icns'])
  writeFileSync(assets + '/Keyboards.json', JSON.stringify(switches.map(id => ({ id, name: label(id) }))))
  writeFileSync(assets + '/MousePacks.json', JSON.stringify(mousePacks))
  for (const id of [...switches, ...mousePacks.map(pack => pack.id)]) {
    const { default: pack } = await import('../dist/' + (id === 'orochi' ? id : 'generated/' + id) + '.js')
    writeFileSync(assets + '/' + id + '.json', JSON.stringify(pack.keys))
    // Write a seekable file with an accurate frame count for AVAudioFile.
    run('ffmpeg', ['-v', 'error', '-y', '-i', 'pipe:0', '-c:a', 'pcm_s16le', assets + '/' + id + '.wav'],
      { input: Buffer.from(pack.data, 'base64') })
  }
}
const { build } = await import('vite')
const parser = await build({ configFile: false, logLevel: 'error', build: {
  write: false, lib: { entry: 'desktop/import.js', formats: ['iife'], name: 'PackReader' },
} })
writeFileSync(assets + '/Import.js', parser[0].output[0].code)
copyFileSync('node_modules/fflate/LICENSE', assets + '/FFLATE-LICENSE.txt')
// Punch the same Return legend through the monochrome status item.
const mark = readFileSync('assets/mark.svg', 'utf8')
const legend = mark.match(/<path id="return"[^>]+\/>/)[0]
  .replace('#fff6e6', 'black').replace('stroke-width="2"', 'stroke-width="2.4"')
const shell = mark.match(/id="shell-shape" d="([^"]+)"/)[1]
const face = mark.match(/id="face-shape" d="([^"]+)"/)[1]
const template = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
  <mask id="cut">
    <rect y="39" width="48" height="11" rx="6" fill="white"/>
    <path d="${face}" stroke="black" stroke-width="7"/>
  </mask>
  <mask id="key"><rect width="48" height="48" fill="white"/>${legend}</mask>
  <path d="${shell}" mask="url(#cut)"/>
  <path d="${face}" mask="url(#key)"/>
</svg>`
for (const scale of [1, 2]) {
  const image = new Resvg(template, { fitTo: { mode: 'width', value: 18 * scale } })
  writeFileSync(assets + '/MenuReturn' + (scale === 2 ? '@2x' : '') + '.png', image.render().asPng())
}
copyFileSync('desktop/Info.plist', contents + '/Info.plist')
const sources = readdirSync('desktop/App').filter(name => name.endsWith('.swift')).map(name => 'desktop/App/' + name)
const development = !universal && !process.env.CLACKETY_SIGN_IDENTITY
const flags = development ? ['-D', 'CLACKETY_DEVELOPMENT'] : []
const nativeArch = process.arch === 'arm64' ? 'arm64' : 'x86_64'
const architectures = universal ? ['arm64', 'x86_64'] : [nativeArch]
const decoder = vorbisDecoder(stage, assets)
const binaries = architectures.map(arch => {
  const output = universal ? stage + '/Clackety-' + arch : exe
  run('swiftc', [...flags, '-O', '-whole-module-optimization', '-target', arch + '-apple-macos15.0',
    ...sources, ...decoder(arch), '-o', output], { stdio: 'inherit' })
  return output
})
if (universal) run('lipo', ['-create', ...binaries, '-output', exe])
if (testOnly || organizer) {
  if (testOnly) run('plutil', ['-replace', 'CFBundleIdentifier', '-string', 'dev.clackety.tests', contents + '/Info.plist'])
  run('codesign', ['--force', '--options', 'runtime', '--sign', '-', app])
} else signDesktop(app, release)

// Exercise the exact archived app without swapping the local Input Monitoring identity.
const archive = stage + '/Clackety.zip'
run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, archive])
let checkedExe = exe
if (universal) {
  const unpacked = stage + '/unpacked'
  const bundle = unpacked + '/Clackety.app'
  run('ditto', ['-x', '-k', archive, unpacked])
  run('codesign', ['--verify', '--strict', '--all-architectures', bundle])
  if (release) {
    const signature = spawnSync('codesign', ['--display', '--verbose=4', bundle], { encoding: 'utf8' })
    if (signature.status !== 0 || !/^Authority=Developer ID Application:/m.test(signature.stderr))
      throw Error('Release signing requires a Developer ID Application certificate.')
  }
  checkedExe = bundle + '/Contents/MacOS/Clackety'
  run('lipo', [checkedExe, '-verify_arch', ...architectures])
}
const fixture = stage + '/keyboard.clackety'
const imported = readPack(readFileSync('packs/novelkeys-cream.zip'))
const audio = readFileSync('assets/clicks/click-press.wav').toString('base64')
writeFileSync(fixture, JSON.stringify({
  name: 'Test keyboard', base: 'imported', imported,
  overrides: { Space: { voice: 'cherry-mx-red-abs' }, KeyC: { audio } },
}))
const { checkLayout } = await import('../assets/layout.js')
// Use a real compressed recording for Mechvibes imports, including a
// distinct key release and a press-only mouse button.
const ogg = run('ffmpeg', ['-v', 'error', '-i', 'assets/clicks/click-press.wav',
  '-ac', '2', '-c:a', 'vorbis', '-strict', 'experimental', '-f', 'ogg', 'pipe:1'])
function mechvibes(name, definitions) {
  const file = stage + '/' + name + '.zip'
  writeFileSync(file, zipSync({
    'pack/config.json': strToU8(JSON.stringify({ name, config_version: 2, audio_file: 'sample.ogg', definitions })),
    'pack/sample.ogg': ogg,
  }))
  return file
}
const key = { timing: [[0, 20], [20, 40]] }
const board = mechvibes('Keyboard', { KeyA: key, Space: key })
const clicks = mechvibes('Mouse', { MouseLeft: key, MouseRight: { timing: [[0, 30]] } })
for (const arch of architectures) {
  if (arch !== nativeArch && !(arch === 'x86_64' && existsSync('/Library/Apple/usr/libexec/oah/libRosettaRuntime'))) {
    console.log('Verified ' + arch + ' binary. Execution unavailable on this Mac.')
    continue
  }
  const exported = stage + '/roundtrip-' + arch + '.clackety'
  run('arch', ['-' + arch, checkedExe, '--test', '--packs', 'packs/novelkeys-cream.zip', 'assets/orochi.zip',
    '--mechvibes', board, clicks, '--layout', fixture, '--export', exported], { stdio: 'inherit' })
  const result = JSON.parse(readFileSync(exported, 'utf8'))
  checkLayout(result, id => switches.includes(id))
  assert.equal(result.base, 'imported')
  assert.deepEqual(result.imported, JSON.parse(readFileSync(fixture, 'utf8')).imported)
  assert.equal(result.overrides.KeyC.audio, audio)
  assert.equal(result.overrides.Space.voice, 'cherry-mx-red-abs')
  assert.equal(result.overrides.KeyA.voice, 'topre')
  assert.equal(result.overrides.KeyB.muted, true)
  console.log('Verified Mac and extension keyboard round trip on ' + arch)
}
if (organizer) {
  // Xcode re-signs this local archive when exporting for Direct Distribution.
  const info = JSON.parse(run('plutil', ['-convert', 'json', '-o', '-', contents + '/Info.plist']))
  const { CFBundleIdentifier, CFBundleShortVersionString, CFBundleVersion } = info
  const archiveDir = stage + '/Clackety.xcarchive'
  const target = 'desktop/dist/Clackety-' + CFBundleShortVersionString + '-' + CFBundleVersion + '.xcarchive'
  if (existsSync(target)) throw Error('Archive already exists at ' + target + '. Move it first to preserve its notarization history.')
  const metadata = archiveDir + '/Info.plist'
  const path = 'Applications/Clackety.app'
  mkdirSync(archiveDir + '/Products/Applications', { recursive: true })
  renameSync(app, archiveDir + '/Products/' + path)
  run('plutil', ['-convert', 'xml1', '-o', metadata, '-'], { input: JSON.stringify({
    ApplicationProperties: {
      ApplicationPath: path, Architectures: architectures, CFBundleIdentifier, CFBundleShortVersionString, CFBundleVersion,
      IconPaths: [path + '/Contents/Resources/Clackety.icns'],
    },
    ArchiveVersion: 2, Name: 'Clackety', SchemeName: 'Clackety',
  }) })
  run('plutil', ['-insert', 'CreationDate', '-date', new Date().toISOString().slice(0, 19) + 'Z', metadata])
  renameSync(archiveDir, target)
  console.log('Open ' + target + ' in Xcode Organizer for Direct Distribution. This archive is not ready for users.')
} else if (release) {
  const target = 'desktop/dist/Clackety-for-notarization.zip'
  renameSync(archive, target)
  console.log('Ready for notarization at ' + target)
} else if (!testOnly) {
  // Leave the installed, signed development build intact if any check fails.
  const backup = stage + '/previous.app'
  if (existsSync(destination)) renameSync(destination, backup)
  try {
    renameSync(app, destination)
    renameSync(archive, 'desktop/dist/Clackety-local.zip')
  } catch (error) {
    if (existsSync(destination)) renameSync(destination, app)
    if (existsSync(backup)) renameSync(backup, destination)
    throw error
  }
  console.log(destination)
}
