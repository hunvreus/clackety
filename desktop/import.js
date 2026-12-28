// JavaScriptCore has no DOM. Only this bundled code runs, with no file or
// network APIs. Archive entries stay in memory and are never evaluated.
import { readPack } from '../assets/import-pack.js'
const table = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const values = new Uint8Array(128)
for (let i = 0; i < table.length; i++) values[table.charCodeAt(i)] = i
globalThis.btoa = raw => {
  const parts = []
  for (let i = 0; i < raw.length; i += 3) {
    const n = raw.charCodeAt(i) << 16 | raw.charCodeAt(i + 1) << 8 | raw.charCodeAt(i + 2)
    parts.push(table[n >> 18] + table[n >> 12 & 63] +
      (i + 1 < raw.length ? table[n >> 6 & 63] : '=') + (i + 2 < raw.length ? table[n & 63] : '='))
  }
  return parts.join('')
}
globalThis.unpack = (base64, mouse) => {
  const bytes = new Uint8Array(base64.length / 4 * 3)
  let index = 0, bits = 0, n = 0
  for (let i = 0; i < base64.length; i++) {
    const c = base64.charCodeAt(i)
    if (c === 61) break
    n = n << 6 | values[c]
    bits += 6
    if (bits >= 8) bytes[index++] = n >> (bits -= 8)
  }
  return JSON.stringify(readPack(bytes.subarray(0, index), mouse))
}
