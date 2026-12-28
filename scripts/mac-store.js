import { testDesktop } from './test-desktop.js'
import assert from 'node:assert/strict'
import { execFileSync as run } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { basename, resolve } from 'node:path'

function plist(path) {
  return JSON.parse(run('plutil', ['-convert', 'json', '-o', '-', path]))
}

// Xcode builds the Store executable, dSYM and archive. Share the offline
// resources and statically linked decoder with the Developer ID build.
export function archiveStore(stage, resources, decoder, architectures) {
  const info = plist('desktop/Info.plist')
  const target = 'desktop/dist/Clackety-Store-' + info.CFBundleShortVersionString + '-' + info.CFBundleVersion + '.xcarchive'
  if (existsSync(target)) throw Error('Preserve the existing archive before rebuilding ' + target)
  const inputs = stage + '/Store'
  mkdirSync(inputs + '/Headers', { recursive: true })
  for (const header of decoder.headers) cpSync(header, inputs + '/Headers/' + basename(header), { recursive: true })
  const libraries = architectures.map(arch => {
    const file = stage + '/ClacketyVorbis-' + arch + '.a'
    run('xcrun', ['libtool', '-static', '-no_warning_for_no_symbols', '-o', file, ...decoder.compile(arch)])
    return file
  })
  run('lipo', ['-create', ...libraries, '-output', inputs + '/libClacketyVorbis.a'])
  renameSync(resources, inputs + '/Resources')
  const prepared = 'desktop/dist/Store'
  rmSync(prepared, { recursive: true, force: true })
  renameSync(inputs, prepared)

  // Local archives require no distribution credentials. Organizer applies
  // the team's App Store signature when validating or uploading.
  const archive = resolve(stage, 'Clackety.xcarchive')
  run('xcodebuild', ['-quiet', '-project', 'desktop/Clackety.xcodeproj', '-scheme', 'Clackety',
    '-configuration', 'Release', '-destination', 'generic/platform=macOS',
    '-derivedDataPath', resolve(stage, 'DerivedData'), '-archivePath', archive,
    'CODE_SIGN_IDENTITY=-', 'CODE_SIGN_INJECT_BASE_ENTITLEMENTS=NO', 'archive'], { stdio: 'inherit' })

  const app = archive + '/Products/Applications/Clackety.app'
  const contents = app + '/Contents'
  const built = plist(contents + '/Info.plist')
  for (const key of ['CFBundleIdentifier', 'CFBundleVersion', 'CFBundleShortVersionString', 'LSApplicationCategoryType'])
    assert.equal(built[key], info[key], key)
  run('codesign', ['--verify', '--strict', '--all-architectures', app])
  const entitlements = run('codesign', ['-d', '--entitlements', '-', '--xml', app], { stdio: ['ignore', 'pipe', 'ignore'] })
  const signed = JSON.parse(run('plutil', ['-convert', 'json', '-o', '-', '-'], { input: entitlements }))
  assert.deepEqual(signed, plist('desktop/Clackety.entitlements'))
  for (const name of readdirSync(prepared + '/Resources')) {
    const path = contents + '/Resources/' + name
    if (name === 'PrivacyInfo.xcprivacy') assert.deepEqual(plist(path), plist('desktop/PrivacyInfo.xcprivacy'))
    else assert.ok(readFileSync(path).equals(readFileSync(prepared + '/Resources/' + name)), name)
  }
  const executable = contents + '/MacOS/Clackety'
  run('lipo', [executable, '-verify_arch', ...architectures])
  const ids = path => run('dwarfdump', ['--uuid', path], { encoding: 'utf8' }).trim()
    .split('\n').map(line => line.split(' ')[1]).sort()
  const binaryIDs = ids(executable)
  assert.equal(binaryIDs.length, architectures.length)
  assert.deepEqual(binaryIDs, ids(archive + '/dSYMs/Clackety.app.dSYM'))
  testDesktop(stage, app, architectures, { sandbox: true })
  renameSync(archive, target)
  console.log('Verified sandbox, resources, symbols and universal executable in ' + target)
}
