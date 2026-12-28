// Stem and housing finishes for the illustrated palette. Keycaps use the same
// stem tint, lightened for legibility on a physical-looking key.
const finishes = {
  'novelkeys-cream': ['#e3c798', '#f5e6c7'],
  'cherry-mx-red-abs': ['#de3827', '#494645'],
  'drop-holy-panda': ['#ed7923', '#f3e9d9'],
  'gateron-turquoise-tealios': ['#30acaa', '#d6e3e1'],
  'everglide-crystal-purple': ['#9965d3', '#dbd0e7'],
  'cherry-mx-blue-abs': ['#2374c4', '#46474a'],
  'durock-alpaca': ['#ea9299', '#7a7c80'],
  'kailh-box-navy': ['#254a76', '#ece8e1'],
  'cherry-mx-black-abs': ['#353433', '#52514f'],
  'cherry-mx-brown-abs': ['#9a6541', '#4a4541'],
  'topre': ['#80868b', '#404046'],
  'quirky-quack': ['#efb922', '#fbe696'],
  'alps-skcm-blue': ['#749ad5', '#dfdccd'],
  'cherry-mx-red-pbt': ['#f0594e', '#dad7ce'],
  'cherry-mx-black-pbt': ['#575568', '#dededb'],
  'cherry-mx-brown-pbt': ['#b18157', '#ebe6da'],
  'cherry-mx-blue-pbt': ['#489adc', '#e1e5ec'],
  'everglide-oreo': ['#eeeae2', '#323235'],
  'gateron-ink-black': ['#343d45', '#68727b'],
  'gateron-ink-red': ['#b02946', '#d05a5e'],
  'topre-purple-hybrid-pbt': ['#7057a0', '#514d57'],
  'ibm-buckling-spring': ['#b6a994', '#575350'],
  'nuphy-raspberry': ['#c92d5c', '#f1dfe3'],
  'leobog-reaper': ['#8d939b', '#3b3d43'],
  'type-joy': ['#80a969', '#d9e9c8'],
}
export const order = Object.keys(finishes)
export const finish = name => finishes[name] ?? ['#dc7442', '#f7debb']

// Layered shell, contact pins and raised cross stem, drawn on the same
// isometric plane so the silhouette stays consistent across finishes.
export const model = `<svg viewBox="0 0 96 92" aria-hidden="true">
  <path fill="#aa7b31" d="M26 65l4 2v11l-4-2zm36 5 4-2v11l-4 2z"/>
  <path fill="var(--shade)" d="M40 70h16v12q-8 9-16 0z"/>
  <path fill="var(--shell)" d="M13 43h70v17l-6 4v4L48 82 19 68v-4l-6-4z"/>
  <path fill="#100a0640" d="M13 48l35 17v17L19 68v-4l-6-4z"/>
  <path fill="#100a0677" d="M48 62l35-16v14l-6 4v4L48 82z"/>
  <path fill="#100a0660" d="M22 55l7 3v8l-7-3zm45 5 7-4v8l-7 4z"/>
  <path fill="var(--shell)" d="M8 42l40-21 40 21v6L48 69 8 48z"/>
  <path fill="#0003" d="M8 42l40 21 40-21v6L48 69 8 48z"/>
  <path fill="#fff6" d="M8 42l40 20 40-20v2L48 65 8 44z"/>
  <path fill="var(--shell)" d="M14 43l8-19 26-13 26 13 8 19-34 17z"/>
  <path fill="#fff5" d="M22 24l26-13 26 13-26 14z"/>
  <path fill="#18100848" d="M48 38l26-14 8 19-34 17z"/>
  <path fill="#fff5" d="M22 24l26 13v2L22 26 16 43l-2-1z"/>
  <path fill="var(--shade)" d="M29 24l19-10 19 10-19 11z"/>
  <path fill="#19161580" d="M30 37l10 5-2 10-11-6zm26 5 10-5 3 9-11 6z"/>
  <path fill="var(--shell)" d="M31 41l7 4-1 4-7-4zm27 4 6-4 1 4-7 4z"/>
  <path fill="var(--stem)" d="M33 25V14l15-8 15 8v11l-15 8z"/>
  <path fill="#0004" d="M33 14l15 8 15-8v11l-15 8-15-8z"/>
  <path fill="#0003" d="M48 22l15-8v11l-15 8z"/>
  <path fill="var(--stem)" d="M33 14l15-8 15 8-15 8z"/>
  <path fill="#0006" d="M36 10l6-3 6 3 6-3 6 3v5l-6 4-6-3-6 3-6-4z"/>
  <path fill="var(--stem)" d="M36 9l6-3 6 3 6-3 6 3-6 3 6 3-6 3-6-3-6 3-6-3 6-3z"/>
  <path fill="#fff9" d="M36 9l6-3 6 3 6-3 6 3-6-2-6 3-6-3zM36 15l6-3-5 4z"/>
</svg>`
