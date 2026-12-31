import { encode } from '../../assets/import-pack.js'

// The Mac reader uses libvorbis for Ogg. An Ogg container alone doesn't
// identify the codec (Opus is a common choice for browser recordings).
function supported(data) {
  const head = atob(data.slice(0, 96))
  const format = head.slice(8, 12)
  return (head.startsWith('RIFF') && format === 'WAVE' && head.slice(12, 16) === 'fmt ' &&
      [1, 3].includes(head.charCodeAt(20)) && head.charCodeAt(21) === 0) ||
    head.startsWith('fLaC') || (head.startsWith('FORM') && ['AIFF', 'AIFC'].includes(format)) ||
    head.startsWith('ID3') || /^\xff[\xfb\xfa\xf3\xf2\xe3\xe2]/.test(head) ||
    (head.startsWith('OggS') && head.includes('\x01vorbis'))
}

function wav(buffer, available) {
  const channels = buffer.numberOfChannels
  const size = 44 + buffer.length * channels * 2
  if (channels < 1 || channels > 2) throw Error('Use a mono or stereo recording.')
  if (Math.ceil(size / 3) * 4 > available)
    throw Error('Converting to WAV would exceed 8.5 MB. Try shorter clips or FLAC.')
  const bytes = new Uint8Array(size)
  const view = new DataView(bytes.buffer)
  const text = (at, value) => bytes.set(new TextEncoder().encode(value), at)
  text(0, 'RIFF')
  view.setUint32(4, size - 8, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, buffer.sampleRate, true)
  view.setUint32(28, buffer.sampleRate * channels * 2, true)
  view.setUint16(32, channels * 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, size - 44, true)
  for (let channel = 0; channel < channels; channel++) {
    const samples = buffer.getChannelData(channel)
    for (let i = 0; i < samples.length; i++) {
      const value = Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32768)))
      view.setInt16(44 + 2 * (i * channels + channel), value, true)
    }
  }
  return encode(bytes)
}

// Convert only at export, including older saved keyboards. No playback,
// changes to the local library, or lossy re-encoding of portable clips.
export async function portableAudio(layout, limit) {
  let context
  async function convert(data) {
    if (!supported(data)) {
      context ??= new OfflineAudioContext(2, 1, 48000)
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
      let buffer
      try { buffer = await context.decodeAudioData(bytes.buffer) }
      catch { throw Error('Could not convert a recording. Replace it with WAV, MP3, FLAC or Ogg Vorbis.') }
      data = wav(buffer, limit)
    }
    limit -= data.length
    return data
  }
  const copy = { ...layout, overrides: { ...layout.overrides } }
  if (layout.imported) {
    const files = []
    for (const file of layout.imported.files) files.push(await convert(file))
    copy.imported = { ...layout.imported, files }
  }
  for (const [code, edit] of Object.entries(layout.overrides)) {
    if (edit.audio) copy.overrides[code] = { ...edit, audio: await convert(edit.audio) }
  }
  return copy
}
