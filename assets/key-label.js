const names = {
  Meta: 'Command', Bracket: 'bracket', CapsLock: 'Caps Lock', Space: 'Space bar',
  Equal: 'Equals', Quote: 'Apostrophe',
}

export function keyLabel(code) {
  if (/^(Key[A-Z]|Digit[0-9])$/.test(code)) return code.slice(-1)
  const side = code.match(/^(Shift|Control|Meta|Alt|Bracket)(Left|Right)$/)
  if (side) return side[2] + ' ' + (names[side[1]] ?? side[1])
  if (code.startsWith('Arrow')) return code.slice(5) + ' arrow'
  return names[code] ?? code
}
