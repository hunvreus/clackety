import { mountKeyboard } from '../assets/player.js'
import { detectInstallation } from './extension.js'
import { bindTheme } from '../assets/theme.js'

bindTheme()
mountKeyboard({
  onSwitch(voice) {
    document.getElementById('chosen').textContent = "'" + voice + "'"
  },
  loadMix(volume, stereo) {
    try {
      const saved = JSON.parse(localStorage.getItem('clackety-audio'))
      if (Number.isInteger(saved?.volume) && saved.volume >= 0 && saved.volume <= Number(volume.max))
        volume.value = saved.volume
      if (typeof saved?.stereo === 'boolean') stereo.checked = saved.stereo
    } catch {
      // Use the defaults if storage is unavailable.
    }
  },
  saveMix(_, level, stereo) {
    try {
      localStorage.setItem('clackety-audio', JSON.stringify({ volume: Math.round(level * 100), stereo }))
    } catch {
      // The controls still work without storage.
    }
  },
})
detectInstallation()

for (const button of document.querySelectorAll('.snippet button')) {
  const code = button.previousElementSibling
  const feedback = button.nextElementSibling
  let reset
  button.onclick = async () => {
    clearTimeout(reset)
    try {
      await navigator.clipboard.writeText(code.textContent)
      feedback.textContent = 'Copied'
      button.classList.add('copied')
    } catch {
      window.getSelection().selectAllChildren(code)
      feedback.textContent = 'Code selected. Copy it manually.'
    }
    reset = setTimeout(() => {
      button.classList.remove('copied')
      feedback.textContent = ''
    }, 1600)
  }
}
