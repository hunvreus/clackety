const aliases = {
  default: 'default',
  del: 'Backspace',
  esc: 'Escape',
  ctrlLeft: 'ControlLeft',
  optionLeft: 'AltLeft',
  optionRight: 'AltRight',
  command: 'MetaLeft',
  arrLeft: 'ArrowLeft',
  arrRight: 'ArrowRight',
  arrDown: 'ArrowDown',
  arrUp: 'ArrowUp',
  pgUp: 'PageUp',
  pgDn: 'PageDown',
  '*': 'NumpadMultiply',
  '+': 'NumpadAdd',
  '/': 'Slash',
  '-': 'Minus',
  '=': 'Equal',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  ';': 'Semicolon',
  "'": 'Quote',
  ',': 'Comma',
  '.': 'Period',
  '\\': 'Backslash',
  '`': 'Backquote',
}

export function keyCode(key) {
  if (/^[a-z]$/.test(key)) return 'Key' + key.toUpperCase()
  if (/^\d$/.test(key)) return 'Digit' + key
  return aliases[key] ?? key[0].toUpperCase() + key.slice(1)
}
