export function checkLayout(layout, builtin) {
  const valid = name => builtin(name) || (name === 'imported' && layout.imported)
  const between = (n, min, max) => Number.isFinite(n) && n >= min && n <= max
  const check = ok => { if (!ok) throw Error('Invalid keyboard configuration.') }
  const audio = data => typeof data === 'string' && data.length && data.length % 4 === 0 && /^[a-zA-Z0-9+/]+={0,2}$/.test(data)
  const nameOK = name => typeof name === 'string' && name.trim().length > 0 &&
    name.length <= 75 && !/[\u0000-\u001f\u007f]/.test(name)
  const keyOK = code => /^[A-Za-z][A-Za-z0-9]{0,31}$/.test(code) && !Object.hasOwn(Object.prototype, code)
  const record = value => value && typeof value === 'object' && !Array.isArray(value)
  check(record(layout) && valid(layout.base) && record(layout.overrides))
  check(layout.audioId === undefined && (layout.name === undefined || nameOK(layout.name)))
  if (layout.imported !== undefined) {
    check(record(layout.imported))
    const { name, files, keys } = layout.imported
    check(nameOK(name) && Array.isArray(files) && files.length > 0 && files.length <= 256 && files.every(audio))
    check(record(keys) && Object.keys(keys).length > 0 && Object.keys(keys).length <= 256)
    for (const [code, entry] of Object.entries(keys)) {
      check(record(entry) && keyOK(code))
      const { file, timing, upFile } = entry
      check(Number.isInteger(file) && between(file, 0, files.length - 1))
      if (upFile !== undefined) check(Number.isInteger(upFile) && between(upFile, 0, files.length - 1))
      if (timing !== undefined) check(Array.isArray(timing) && [1, 2].includes(timing.length) &&
        timing.every(t => Array.isArray(t) && t.length === 2 && t.every(Number.isFinite) && t[0] >= 0 && t[1] > t[0]))
    }
  }
  check(Object.keys(layout.overrides).length <= 256)
  for (const [code, edit] of Object.entries(layout.overrides)) {
    check(keyOK(code))
    check(record(edit) && (edit.voice === undefined || valid(edit.voice)))
    check(edit.muted === undefined || typeof edit.muted === 'boolean')
    check(edit.audio === undefined || (edit.voice === undefined && audio(edit.audio)))
    check(edit.volume === undefined || between(edit.volume, 0, 2))
    check(edit.tone === undefined || between(edit.tone, -12, 12))
  }
}
