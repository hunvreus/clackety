// Keep the original IDs for saved settings. Each pair is a real press and
// release. Separate the Master 3 takes into two pools to avoid identical taps.
const recordings = {
  soft: ['mx620-1-'],
  crisp: ['mx-master-3-1-', 'mx-master-3-2-', 'mx-master-3-3-', 'mx-master-3-4-'],
  classic: ['click-'],
  tactile: ['middle-click-'],
}

export function recordedClick(name, read) {
  const sampleRate = 48000
  const chunks = []
  let offset = 0
  function append(prefix, phase) {
    const data = read('assets/clicks/' + prefix + phase + '.wav')
    let peak = 0, energy = 0
    for (let i = 0; i < data.length; i += 2) {
      const sample = data.readInt16LE(i)
      peak = Math.max(peak, Math.abs(sample))
      energy += sample * sample
    }
    if (!peak) throw Error('Silent click recording: ' + prefix + phase)
    // Match integrated energy rather than peaks. Leave headroom for transients.
    const target = name === 'soft' ? 265 : 345
    const gain = Math.min(24500 / peak, target / Math.sqrt(energy / sampleRate))
    for (let i = 0; i < data.length; i += 2)
      data.writeInt16LE(Math.round(data.readInt16LE(i) * gain), i)
    const range = [offset, data.length / 2]
    chunks.push(data, Buffer.alloc(192))
    offset += range[1] + 96
    return range
  }
  function pool(takes) {
    return {
      down: takes.map(take => append(take, 'press')),
      up: takes.map(take => append(take, 'release')),
    }
  }
  const takes = recordings[name]
  const Left = pool(takes.slice(0, 2))
  const Right = takes.length > 2 ? pool(takes.slice(2)) : Left
  return { pcm: Buffer.concat(chunks), sampleRate, keys: { Left, Right } }
}
