// npm keeps its self-contained lazy modules. For the two builds where we own
// the asset URLs, ship just the key maps in JS. Loading a switch now fetches
// one binary file, and releasing it also frees the encoded recording.
export async function binaryCatalog(emit) {
  const { catalog, mice, accents } = await import(new URL('../dist/catalog.js', import.meta.url).href)
  const lines = []
  for (const [name, entries] of Object.entries({ catalog, mice, accents })) {
    lines.push('export const ' + name + ' = {')
    for (const [id, load] of Object.entries(entries)) {
      const { default: { data, sampleRate, keys } } = await load()
      const url = emit((name === 'accents' ? 'return-' : '') + id + '.flac', Buffer.from(data, 'base64'))
      lines.push(`  '${id}': () => ({ default: { url: ${url}, sampleRate: ${sampleRate}, keys: ${JSON.stringify(keys)} } }),`)
    }
    lines.push('}')
  }
  return lines.join('\n') + '\n'
}
