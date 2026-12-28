import assert from 'node:assert/strict'
import { execFileSync as run } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { switches } from '../dist/index.js'
import { readPack } from '../assets/import-pack.js'
import { checkLayout } from '../assets/layout.js'

export function testDesktop(stage, app, architectures, { sandbox = false } = {}) {
  const testApp = sandbox ? resolve(stage, 'ClacketyTest.app') : app
  const executable = testApp + '/Contents/MacOS/Clackety'
  const inputs = sandbox ? testApp + '/Contents/Resources/Fixtures' : stage
  let keyboardPack = 'packs/novelkeys-cream.zip'
  let mousePack = 'assets/orochi.zip'
  if (sandbox) {
    // The sandbox can read bundled fixtures. Never modify the archive itself.
    cpSync(app, testApp, { recursive: true })
    mkdirSync(inputs)
    copyFileSync(keyboardPack, inputs + '/novelkeys-cream.zip')
    copyFileSync(mousePack, inputs + '/orochi.zip')
    keyboardPack = inputs + '/novelkeys-cream.zip'
    mousePack = inputs + '/orochi.zip'
  }
  const fixture = inputs + '/keyboard.clackety'
  const imported = readPack(readFileSync(keyboardPack))
  const audio = readFileSync('assets/clicks/click-press.wav').toString('base64')
  writeFileSync(fixture, JSON.stringify({
    name: 'Test keyboard', base: 'imported', imported,
    overrides: { Space: { voice: 'cherry-mx-red-abs' }, KeyC: { audio } },
  }))
  // Use a real compressed recording for Mechvibes imports, including a
  // distinct key release and a press-only mouse button.
  const ogg = run('ffmpeg', ['-v', 'error', '-i', 'assets/clicks/click-press.wav',
    '-ac', '2', '-c:a', 'vorbis', '-strict', 'experimental', '-f', 'ogg', 'pipe:1'])
  function mechvibes(name, definitions) {
    const file = inputs + '/' + name + '.zip'
    writeFileSync(file, zipSync({
      'pack/config.json': strToU8(JSON.stringify({ name, config_version: 2, audio_file: 'sample.ogg', definitions })),
      'pack/sample.ogg': ogg,
    }))
    return file
  }
  const key = { timing: [[0, 20], [20, 40]] }
  const board = mechvibes('Keyboard', { KeyA: key, Space: key })
  const clicks = mechvibes('Mouse', { MouseLeft: key, MouseRight: { timing: [[0, 30]] } })
  let output = stage
  if (sandbox) {
    const id = 'dev.clackety.mac.sandboxcheck'
    run('plutil', ['-replace', 'CFBundleIdentifier', '-string', id, testApp + '/Contents/Info.plist'])
    run('codesign', ['--force', '--options', 'runtime', '--identifier', id, '--sign', '-',
      '--entitlements', 'desktop/Clackety.entitlements', testApp])
    output = resolve(homedir(), 'Library/Containers', id, 'Data/Library/Caches')
  }
  const nativeArch = process.arch === 'arm64' ? 'arm64' : 'x86_64'
  for (const arch of architectures) {
    if (arch !== nativeArch && !(arch === 'x86_64' && existsSync('/Library/Apple/usr/libexec/oah/libRosettaRuntime'))) {
      console.log('Verified ' + arch + ' binary. Execution unavailable on this Mac.')
      continue
    }
    const exported = output + '/roundtrip-' + randomUUID() + '.clackety'
    run('arch', ['-' + arch, executable, '--test', '--packs', keyboardPack, mousePack,
      '--mechvibes', board, clicks, '--layout', fixture, '--export', exported], { stdio: 'inherit' })
    const result = JSON.parse(readFileSync(exported, 'utf8'))
    unlinkSync(exported)
    checkLayout(result, id => switches.includes(id))
    assert.equal(result.base, 'imported')
    assert.deepEqual(result.imported, JSON.parse(readFileSync(fixture, 'utf8')).imported)
    assert.equal(result.overrides.KeyC.audio, audio)
    assert.equal(result.overrides.Space.voice, 'cherry-mx-red-abs')
    assert.equal(result.overrides.KeyA.voice, 'topre')
    assert.equal(result.overrides.KeyB.muted, true)
    console.log('Verified Mac and extension keyboard round trip on ' + arch)
  }
}
