import { Check, ChevronLeft, ChevronRight, Copy, Moon, Plus, Sun, Trash2, Volume2, VolumeX } from 'lucide'

const icons = {
  speaker: Volume2,
  muted: VolumeX,
  moon: Moon,
  sun: Sun,
  left: ChevronLeft,
  right: ChevronRight,
  copy: Copy,
  check: Check,
  add: Plus,
  remove: Trash2,
  play: [['path', { d: 'M6 3L21 12L6 21Z' }]],
}

export function inlineIcons(html) {
  return html.replace(/<!-- icon:(\w+) -->/g, (_, name) => {
    const shapes = icons[name].map(([tag, attrs]) => {
      const attributes = Object.entries(attrs)
        .filter(([key]) => key !== 'rx' && key !== 'ry')
        .map(([key, value]) => `${key}="${value}"`)
        .join(' ')
      return `<${tag} ${attributes}/>`
    })
    return `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24">${shapes.join('')}</svg>`
  })
}
