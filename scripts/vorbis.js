import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'

// Pin Xiph's published sources and digests (https://xiph.org/downloads/).
// Compile into the app so importing a ZIP never requires Homebrew or a network.
function source(stage, name, version, digest) {
  const dir = 'lib' + name + '-' + version
  const cache = resolve('desktop/dist/.sources')
  const archive = cache + '/' + dir + '.tar.xz'
  const url = 'https://downloads.xiph.org/releases/' + name + '/' + dir + '.tar.xz'
  mkdirSync(cache, { recursive: true })
  const bytes = existsSync(archive) ? readFileSync(archive)
    : execFileSync('curl', ['-qfsSL', '--proto', '=https', '--retry', '2', '--max-time', '90', url],
      { maxBuffer: 2_000_000 })
  if (createHash('sha256').update(bytes).digest('hex') !== digest)
    throw Error('Unexpected ' + dir + ' archive. Check ' + archive + ' and the Xiph checksum.')
  if (!existsSync(archive)) writeFileSync(archive, bytes, { flag: 'wx' })
  execFileSync('tar', ['-xf', '-', '-C', stage], { input: bytes, env: { ...process.env, LC_ALL: 'C' } })
  return resolve(stage, dir)
}

export function vorbisDecoder(stage, resources) {
  const ogg = source(stage, 'ogg', '1.3.6', '5c8253428e181840cd20d41f3ca16557a9cc04bad4a3d04cce84808677fa1061')
  const vorbis = source(stage, 'vorbis', '1.3.7', 'b33cc4934322bcbf6efcbacf49e3ca01aadbea4114ec9589d1b1e9d20f72954b')
  copyFileSync(ogg + '/COPYING', resources + '/OGG-LICENSE.txt')
  copyFileSync(vorbis + '/COPYING', resources + '/VORBIS-LICENSE.txt')
  const module = vorbis + '/include'
  writeFileSync(module + '/module.modulemap', 'module CVorbis [system] { header "vorbis/vorbisfile.h" export * }\n')
  const includes = ['-I' + ogg + '/include', '-I' + module]
  const sources = [
    ogg + '/src/bitwise.c', ogg + '/src/framing.c',
    ...('mdct smallft block envelope window lsp lpc analysis synthesis psy info floor1 floor0 ' +
      'res0 mapping0 registry codebook sharedbook lookup bitrate vorbisfile')
      .split(' ').map(name => vorbis + '/lib/' + name + '.c'),
  ]
  function compile(arch) {
    const cwd = resolve(stage, 'decoder-' + arch)
    mkdirSync(cwd)
    execFileSync('clang', ['-target', arch + '-apple-macos15.0', '-Os', '-DNDEBUG',
      '-fvisibility=hidden', ...includes, '-I' + vorbis + '/lib', '-c', ...sources], { cwd, stdio: 'inherit' })
    return sources.map(path => resolve(cwd, basename(path, '.c') + '.o'))
  }
  return {
    compile,
    headers: [ogg + '/include/ogg', module + '/vorbis', module + '/module.modulemap'],
    swiftFlags: [...includes, '-Xcc', '-DOV_EXCLUDE_STATIC_CALLBACKS', '-Xlinker', '-dead_strip'],
  }
}
