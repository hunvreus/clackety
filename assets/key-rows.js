const letters = (row) => [...row].map((letter) => ['Key' + letter, letter])
export const rows = [
  [
    ['Escape', 'esc'],
    ...[...'1234567890'].map((n) => ['Digit' + n, n]),
    ['Minus', '−'],
    ['Equal', '='],
    ['Backspace', '⌫', 2],
  ],
  [
    ['Tab', 'tab', 1.5],
    ...letters('QWERTYUIOP'),
    ['BracketLeft', '['],
    ['BracketRight', ']'],
    ['Backslash', '\\', 1.5],
  ],
  [
    ['CapsLock', 'caps', 1.75],
    ...letters('ASDFGHJKL'),
    ['Semicolon', ';'],
    ['Quote', "'"],
    ['Enter', '↩', 2.25],
  ],
  [
    ['ShiftLeft', 'shift', 2.25],
    ...letters('ZXCVBNM'),
    ['Comma', ','],
    ['Period', '.'],
    ['Slash', '/'],
    ['ShiftRight', 'shift', 2.75],
  ],
  [
    ['ControlLeft', 'ctrl', 1.25],
    ['AltLeft', 'alt', 1.25],
    ['MetaLeft', '⌘', 1.25],
    ['Space', '', 6.25],
    ['MetaRight', '⌘'],
    ['ArrowLeft', '←'],
    ['ArrowUp', '↑'],
    ['ArrowDown', '↓'],
    ['ArrowRight', '→'],
  ],
]
