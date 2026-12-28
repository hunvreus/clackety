import { keyLabel } from './key-label.js'
import { keyCode } from './key-code.js'
import { strFromU8, unzipSync } from 'fflate'

// The old IOHook scan codes follow physical rows, not character values.
const legacy = new Map()
function row(start, codes) {
  codes.split(' ').forEach((key, i) => legacy.set(String(start + i), key.length === 1
    ? (/\d/.test(key) ? 'Digit' : 'Key') + key : key))
}
row(1, 'Escape 1 2 3 4 5 6 7 8 9 0 Minus Equal Backspace Tab Q W E R T Y U I O P BracketLeft BracketRight Enter ControlLeft A S D F G H J K L Semicolon Quote Backquote ShiftLeft Backslash Z X C V B N M Comma Period Slash ShiftRight NumpadMultiply AltLeft Space CapsLock F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 NumLock ScrollLock Numpad7 Numpad8 Numpad9 NumpadSubtract Numpad4 Numpad5 Numpad6 NumpadAdd Numpad1 Numpad2 Numpad3 Numpad0 NumpadDecimal')
row(87, 'F11 F12')
row(91, 'F13 F14 F15')
row(3597, 'NumpadEqual')
row(3612, 'NumpadEnter ControlRight')
row(3637, 'NumpadDivide')
row(3639, 'PrintScreen AltRight')
row(3653, 'Pause')
row(3675, 'MetaLeft MetaRight ContextMenu')
for (const start of [3655, 57415]) {
  row(start, 'Home ArrowUp PageUp')
  row(start + 4, 'ArrowLeft')
  row(start + 6, 'ArrowRight')
  row(start + 8, 'End ArrowDown PageDown Insert Delete')
}

export function encode(bytes) {
  let raw = ''
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(raw)
}

function packName(value, fallback) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 75) || fallback
}

export function readPack(bytes, mouse = false) {
  if (!bytes.length) throw Error('The ZIP is empty.')
  let total = 0
  let count = 0
  const archive = unzipSync(bytes, { filter(entry) {
    const path = entry.name.replaceAll('\\', '/')
    if (!/(^|\/)config\.json$|\.(wav|ogg|mp3|flac)$/i.test(path) || path.startsWith('__MACOSX/')) return false
    total += entry.originalSize
    if (total > 6_000_000 || ++count > 256) throw Error('Use a pack under 6 MB uncompressed with fewer than 256 audio files.')
    return true
  } })
  total = 0
  const contents = Object.create(null)
  for (const [name, data] of Object.entries(archive)) {
    total += data.byteLength
    if (total > 6_000_000) throw Error('Use a pack under 6 MB uncompressed.')
    const normalized = name.replaceAll('\\', '/')
    if (!data.byteLength) throw Error('The pack contains an empty file.')
    if (Object.hasOwn(contents, normalized)) throw Error('Duplicate audio file.')
    contents[normalized] = data
  }
  const manifests = Object.keys(contents).filter(path => /(^|\/)config\.json$/i.test(path))
  if (manifests.length !== 1) throw Error('Choose one sound pack ZIP containing a config.json.')
  const path = manifests[0]
  const dir = path.slice(0, -'config.json'.length)
  const config = JSON.parse(strFromU8(contents[path]))
  const definitions = config.definitions ?? config.defs
  const files = []
  const indices = new Map()
  const keys = {}
  function finish(name) {
    if (Object.keys(keys).length > 256) throw Error('The pack contains more than 256 key assignments.')
    return { name, files, keys }
  }
  if (config.sounds) {
    if (mouse !== (config.metadata?.category === 'mouse')) throw Error('Choose the matching pack type.')
    function clip(path) {
      const file = dir + String(path).replaceAll('\\', '/').replace(/^\.\//, '')
      if (!Object.hasOwn(contents, file) || !/\.(wav|ogg|mp3|flac)$/i.test(file)) throw Error('Missing audio.')
      if (!indices.has(file)) indices.set(file, files.push(encode(contents[file])) - 1)
      return indices.get(file)
    }
    for (const [name, sample] of Object.entries(config.sounds)) {
      if (!name || !sample?.down?.length) continue
      const code = keyCode(name)
      if (typeof code !== 'string' || !/^[A-Za-z][A-Za-z0-9]{0,31}$/.test(code) || Object.hasOwn(Object.prototype, code)) continue
      keys[code] = { file: clip(sample.down[0]), upFile: sample.up?.length ? clip(sample.up[0]) : undefined }
    }
    if (!files.length || (mouse && (!keys.Left || !keys.Right))) throw Error('Missing click or key sounds.')
    return finish(packName(config.metadata?.name, 'Imported pack'))
  }
  if (Number(config.config_version) > 2 || (!definitions && !config.defines))
    throw Error('Expected a Mechvibes v1 or v2 keyboard pack.')
  for (const [key, value] of Object.entries(definitions ?? config.defines)) {
    const code = mouse ? (key === 'MouseLeft' ? 'Left' : key === 'MouseRight' ? 'Right' : null)
      : definitions ? key : legacy.get(key)
    if (!code || !/^[A-Za-z][A-Za-z0-9]{0,31}$/.test(code) || /^Mouse/.test(code) ||
        Object.hasOwn(Object.prototype, code) || !value || value === 'null') continue
    const audio = definitions ? value.audio_file || config.audio_file
      : typeof value === 'string' ? value : config.sound
    const file = dir + String(audio).replaceAll('\\', '/').replace(/^\.\//, '')
    if (!Object.hasOwn(contents, file) || !/\.(wav|ogg|mp3|flac)$/i.test(file))
      throw Error('Missing audio for ' + keyLabel(code) + '.')
    if (!indices.has(file)) indices.set(file, files.push(encode(contents[file])) - 1)
    // Classic sprites use [start, length]. V2 stores [start, end] per phase.
    const timing = definitions ? value.timing : Array.isArray(value) ? [[value[0], value[0] + value[1]]] : undefined
    if (timing !== undefined && (!Array.isArray(timing) || ![1, 2].includes(timing.length) ||
        !timing.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite) &&
          pair[0] >= 0 && pair[1] > pair[0]))) throw Error('Unsupported timing for ' + keyLabel(code) + '.')
    keys[code] = { file: indices.get(file), timing }
  }
  if (mouse) {
    if (!keys.Left || !keys.Right) throw Error('Choose a mouse ZIP with left and right click sounds.')
    return finish(packName(config.name, 'Imported mouse'))
  }
  if (!files.length) throw Error('No supported keyboard keys found.')
  return finish(packName(config.name, 'Imported keyboard'))
}
