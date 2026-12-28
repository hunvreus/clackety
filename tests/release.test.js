import assert from 'node:assert/strict'
import test from 'node:test'
import { accepted, developerID } from '../scripts/release-mac.js'

const first = 'A'.repeat(40)
const other = 'B'.repeat(40)
const name = 'Developer ID Application: Clackety Test (ABCDEFGHIJ)'
const valid = '  1) ' + first + ' "' + name + '"'
const multiple = valid + '\n  2) ' + other + ' "Developer ID Application: Other Team (1234567890)"'

test('release signing requires the correct identity and never guesses between teams', () => {
  assert.deepEqual(developerID(valid), { hash: first, name, team: 'ABCDEFGHIJ' })
  assert.throws(() => developerID('0 valid identities found'), /No matching/)
  for (const type of ['Apple Development', 'Developer ID Installer', 'Apple Distribution', 'Clackety Local Development'])
    assert.throws(() => developerID(valid.replace('Developer ID Application', type)), /No matching/)
  assert.throws(() => developerID(multiple), /Multiple/)
  assert.throws(() => developerID(multiple, '-'), /No matching/)
  assert.equal(developerID(multiple, name).hash, first)
  assert.equal(developerID(multiple, other.toLowerCase()).team, '1234567890')
})

test('distribution requires Apple acceptance for this exact submission', () => {
  const id = 'current-submission'
  for (const status of ['Invalid', 'Rejected', 'In Progress', undefined])
    assert.throws(() => accepted({ status, id }, id))
  assert.throws(() => accepted({ status: 'Accepted', id: 'previous-submission' }, id))
  assert.doesNotThrow(() => accepted({ status: 'Accepted', id }, id))
})
